// Auditoría contable de un proyecto: compara lo CONTRATADO (presupuesto con
// todas sus actividades + Change Orders) contra lo FACTURADO (facturas manuales
// + estimaciones por avance) y lo COBRADO. Función pura: no toca la base de datos.
//
// Conceptos:
//  - Valor facturado: valor del TRABAJO reconocido en las facturas (antes de
//    restar el anticipo amortizado). Es lo que se compara contra lo contratado.
//  - Facturado en dinero: suma de los montos de las facturas (ya neto de anticipo).
//  - Anticipo: lo cobrado por adelantado debe quedar amortizado a $0 al final.

export const TOLERANCIA = 1 // dólares

export type ActividadAud = {
  id: string
  codigo: string | null
  nombre: string
  costo_presupuesto: number | null
  avance_porcentaje: number | null
  disciplina_presupuesto: string | null
  activa: boolean | null
  excluir_de_avance: boolean | null
}
export type COAud = { id: string; numero: string | null; titulo: string; impacto_costo: number | null }
export type FacturaAud = {
  id: string
  numero: string | null
  descripcion: string | null
  monto: number
  amortizacion_anticipo: number | null
  monto_cobrado: number | null
  estado: string
  fecha_emision: string | null
  periodo_fin: string | null
  change_order_id: string | null
  es_anticipo: boolean | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  desglose_actividades: any
}
export type AsignacionAud = {
  id: string
  factura_id: string
  tipo: "actividad" | "change_order" | "indirectos" | "utilidad" | "otro"
  actividad_id: string | null
  change_order_id: string | null
  concepto: string | null
  valor_trabajo: number
}

export type EntradaAuditoria = {
  proyecto: {
    nombre: string
    codigo: string
    estado: string
    presupuesto_base: number | null
    presupuesto_venta: number | null
  }
  indirectosContratados: number
  actividades: ActividadAud[]
  actividadesCO: { actividad_id: string; change_order_id: string }[]
  changeOrders: COAud[]
  facturas: FacturaAud[]
  asignaciones: AsignacionAud[]
}

export type EstadoLinea = "cuadra" | "en_curso" | "sin_facturar" | "sobrefacturado" | "sin_asignar" | "en_borrador"

export type LineaAud = {
  clave: string
  grupo: string
  codigo: string | null
  nombre: string
  contratado: number
  facturado: number
  diferencia: number // facturado - contratado
  estado: EstadoLinea
  avancePct: number | null
  referencias: string[] // números de las facturas donde se cobró esta línea
  enBorrador: number // valor que ya viene en estimaciones en borrador (aún sin aprobar)
  referenciasBorrador: string[]
}

export type TipoFactura = "anticipo" | "anticipo_co" | "estimacion" | "manual"

export type FacturaClasif = {
  id: string
  numero: string | null
  descripcion: string | null
  tipo: TipoFactura
  monto: number
  amortizacion: number
  cobrado: number
  estado: string
  fecha: string | null
  asignado: number
  sinCobertura: boolean
}

export type Hallazgo = { nivel: "error" | "aviso" | "info"; texto: string }

export type ResultadoAuditoria = {
  veredicto: "cuadra" | "no_cuadra" | "en_curso"
  obraTerminada: boolean
  lineas: LineaAud[]
  facturas: FacturaClasif[]
  borradores: { numero: string | null; monto: number }[]
  hallazgos: Hallazgo[]
  totales: {
    contratado: number
    valorFacturado: number
    diferencia: number
    facturadoDinero: number
    cobrado: number
    porCobrar: number
    anticipos: number
    amortizado: number
    saldoAnticipo: number
  }
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0
const r2 = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 })

const ESTADOS_NO_VIGENTES = ["borrador", "anulada", "cancelada"]

export function calcularAuditoria(e: EntradaAuditoria): ResultadoAuditoria {
  const hallazgos: Hallazgo[] = []
  const obraTerminada = e.proyecto.estado === "completado"
  const venta = num(e.proyecto.presupuesto_venta)
  const base = num(e.proyecto.presupuesto_base)

  // ── Qué actividades pertenecen a un Change Order ──
  const coDeActividad = new Map<string, string>()
  for (const x of e.actividadesCO) coDeActividad.set(x.actividad_id, x.change_order_id)
  const enTablaCO = new Set(coDeActividad.keys())
  // Actividades de CO que no quedaron registradas como tales (ej. creadas a
  // mano): se detectan porque su código empieza con el número del CO.
  for (const a of e.actividades) {
    if (coDeActividad.has(a.id)) continue
    const c = norm(a.codigo)
    if (!c) continue
    const co = e.changeOrders.find((k) => k.numero && c.startsWith(norm(k.numero)))
    if (co) coDeActividad.set(a.id, co.id)
  }

  const facturables = e.actividades.filter((a) => a.activa !== false && !a.excluir_de_avance)
  const actContrato = facturables.filter((a) => !coDeActividad.has(a.id))

  // ── Facturas: clasificación ──
  const asigPorFactura = new Map<string, AsignacionAud[]>()
  for (const a of e.asignaciones) asigPorFactura.set(a.factura_id, [...(asigPorFactura.get(a.factura_id) ?? []), a])

  const vigentes = e.facturas.filter((f) => !ESTADOS_NO_VIGENTES.includes(f.estado))
  const borradores = e.facturas
    .filter((f) => f.estado === "borrador")
    .map((f) => ({ numero: f.numero, monto: num(f.monto) }))

  const tipoDe = (f: FacturaAud): TipoFactura => {
    const n = (f.numero ?? "").toUpperCase()
    if (f.es_anticipo && f.change_order_id) return "anticipo_co"
    if (n.startsWith("ANT-")) return "anticipo"
    if (n.startsWith("EST-")) return "estimacion"
    return "manual"
  }

  const clasif: FacturaClasif[] = vigentes.map((f) => {
    const tipo = tipoDe(f)
    const asign = asigPorFactura.get(f.id) ?? []
    const asignado = r2(asign.reduce((s, a) => s + num(a.valor_trabajo), 0))
    return {
      id: f.id,
      numero: f.numero,
      descripcion: f.descripcion,
      tipo,
      monto: num(f.monto),
      amortizacion: num(f.amortizacion_anticipo),
      cobrado: num(f.monto_cobrado),
      estado: f.estado,
      fecha: f.fecha_emision,
      asignado,
      sinCobertura: tipo === "manual" && asignado === 0,
    }
  })

  // ── Lo facturado por estimaciones (desglose de cada factura EST-) ──
  const estimaciones = vigentes
    .filter((f) => tipoDe(f) === "estimacion")
    .sort((a, b) => (a.periodo_fin ?? a.fecha_emision ?? "").localeCompare(b.periodo_fin ?? b.fecha_emision ?? ""))

  let indBilled = 0
  let utilBilled = 0
  let sinDesglose = 0
  const coGrupos: { texto: string; bruto: number }[] = []
  const actPct = new Map<string, number>() // avance acumulado facturado por actividad
  const actFlat = new Map<string, number>() // valor facturado en renglones planos

  // Referencias: en qué facturas se cobró cada línea
  const refs = new Map<string, string[]>()
  const addRef = (clave: string, numero: string | null) => {
    const n = numero ?? "(sin número)"
    const lista = refs.get(clave) ?? []
    if (!lista.includes(n)) lista.push(n)
    refs.set(clave, lista)
  }
  const claveActividad = (id: string) => (coDeActividad.has(id) ? `co-${coDeActividad.get(id)}` : `act-${id}`)

  for (const f of estimaciones) {
    const desglose = Array.isArray(f.desglose_actividades) ? f.desglose_actividades : []
    if (desglose.length === 0) {
      sinDesglose += num(f.monto) + num(f.amortizacion_anticipo)
      addRef("sin-desglose", f.numero)
      continue
    }
    for (const el of desglose) {
      if (el && typeof el === "object" && "disciplina" in el && el.disciplina) {
        const nombre = String(el.disciplina)
        const bruto = num(el.monto_bruto)
        if (nombre === "Costos indirectos") {
          indBilled += bruto
          addRef("indirectos", f.numero)
        } else if (nombre === "Utilidad del contratista") {
          utilBilled += bruto
          addRef("utilidad", f.numero)
        } else if (nombre.startsWith("Change Order ")) {
          coGrupos.push({ texto: nombre, bruto })
          const co = e.changeOrders.find((k) => k.numero && nombre.startsWith(`Change Order ${k.numero} —`))
          if (co) addRef(`co-${co.id}`, f.numero)
        } else {
          for (const a of el.actividades ?? []) {
            if (a?.actividad_id) {
              actPct.set(String(a.actividad_id), num(a.avance_actual_pct))
              addRef(claveActividad(String(a.actividad_id)), f.numero)
            }
          }
        }
      } else if (el) {
        const id = String(el.actividad_id ?? "")
        const bruto = num(el.monto_bruto)
        if (id.startsWith("indirectos-")) {
          indBilled += bruto
          addRef("indirectos", f.numero)
        } else if (id.startsWith("utilidad-")) {
          utilBilled += bruto
          addRef("utilidad", f.numero)
        } else if (id) {
          actFlat.set(id, (actFlat.get(id) ?? 0) + bruto)
          addRef(claveActividad(id), f.numero)
        }
      }
    }
  }

  // ── Estimaciones en BORRADOR: no cuentan como facturado, pero se muestran
  // para distinguir "falta facturar" de "ya viene en el borrador por aprobar" ──
  const borradoresEst = e.facturas
    .filter((f) => f.estado === "borrador" && tipoDe(f) === "estimacion")
    .sort((a, b) => (a.periodo_fin ?? a.fecha_emision ?? "").localeCompare(b.periodo_fin ?? b.fecha_emision ?? ""))
  let indD = 0
  let utilD = 0
  const coGruposD: { texto: string; bruto: number }[] = []
  const actPctD = new Map<string, number>()
  const actFlatD = new Map<string, number>()
  const refsD = new Map<string, string[]>()
  const addRefD = (clave: string, numero: string | null) => {
    const n = numero ?? "(sin número)"
    const lista = refsD.get(clave) ?? []
    if (!lista.includes(n)) lista.push(n)
    refsD.set(clave, lista)
  }
  for (const f of borradoresEst) {
    const desglose = Array.isArray(f.desglose_actividades) ? f.desglose_actividades : []
    for (const el of desglose) {
      if (el && typeof el === "object" && "disciplina" in el && el.disciplina) {
        const nombre = String(el.disciplina)
        const bruto = num(el.monto_bruto)
        if (nombre === "Costos indirectos") {
          indD += bruto
          addRefD("indirectos", f.numero)
        } else if (nombre === "Utilidad del contratista") {
          utilD += bruto
          addRefD("utilidad", f.numero)
        } else if (nombre.startsWith("Change Order ")) {
          coGruposD.push({ texto: nombre, bruto })
          const co = e.changeOrders.find((k) => k.numero && nombre.startsWith(`Change Order ${k.numero} —`))
          if (co) addRefD(`co-${co.id}`, f.numero)
        } else {
          for (const a of el.actividades ?? []) {
            if (a?.actividad_id) {
              actPctD.set(String(a.actividad_id), num(a.avance_actual_pct))
              addRefD(claveActividad(String(a.actividad_id)), f.numero)
            }
          }
        }
      } else if (el) {
        const id = String(el.actividad_id ?? "")
        const bruto = num(el.monto_bruto)
        if (id.startsWith("indirectos-")) {
          indD += bruto
          addRefD("indirectos", f.numero)
        } else if (id.startsWith("utilidad-")) {
          utilD += bruto
          addRefD("utilidad", f.numero)
        } else if (id) {
          actFlatD.set(id, (actFlatD.get(id) ?? 0) + bruto)
          addRefD(claveActividad(id), f.numero)
        }
      }
    }
  }
  // Valor que aporta el borrador a una actividad (avance del borrador menos lo ya facturado)
  const valorBorradorActividad = (a: ActividadAud) => {
    const pctD = actPctD.get(a.id)
    const porAvance = pctD != null ? (num(a.costo_presupuesto) * Math.max(pctD - (actPct.get(a.id) ?? 0), 0)) / 100 : 0
    return porAvance + (actFlatD.get(a.id) ?? 0)
  }

  const valorEstimacionActividad = (a: ActividadAud) =>
    (actFlat.get(a.id) ?? 0) + (num(a.costo_presupuesto) * (actPct.get(a.id) ?? 0)) / 100

  // ── Valor por asignaciones manuales ──
  const asigAct = new Map<string, number>()
  const asigCO = new Map<string, number>()
  let asigInd = 0
  let asigUtil = 0
  let asigOtro = 0
  const manualesVigentes = new Set(clasif.filter((c) => c.tipo === "manual").map((c) => c.id))
  const numeroDeFactura = new Map(clasif.map((c) => [c.id, c.numero]))
  for (const a of e.asignaciones) {
    if (!manualesVigentes.has(a.factura_id)) continue
    const v = num(a.valor_trabajo)
    const numFactura = numeroDeFactura.get(a.factura_id) ?? null
    if (a.tipo === "actividad" && a.actividad_id) {
      const coId = coDeActividad.get(a.actividad_id)
      if (coId) {
        asigCO.set(coId, (asigCO.get(coId) ?? 0) + v)
        addRef(`co-${coId}`, numFactura)
      } else {
        asigAct.set(a.actividad_id, (asigAct.get(a.actividad_id) ?? 0) + v)
        addRef(`act-${a.actividad_id}`, numFactura)
      }
    } else if (a.tipo === "change_order" && a.change_order_id) {
      asigCO.set(a.change_order_id, (asigCO.get(a.change_order_id) ?? 0) + v)
      addRef(`co-${a.change_order_id}`, numFactura)
    } else if (a.tipo === "indirectos") {
      asigInd += v
      addRef("indirectos", numFactura)
    } else if (a.tipo === "utilidad") {
      asigUtil += v
      addRef("utilidad", numFactura)
    } else {
      asigOtro += v
      addRef("otros", numFactura)
    }
  }

  // ── Avance general (ponderado) para clasificar indirectos/utilidad ──
  const pesoContrato = actContrato.reduce((s, a) => s + num(a.costo_presupuesto), 0)
  const avanceProyecto =
    pesoContrato > 0
      ? actContrato.reduce((s, a) => s + num(a.costo_presupuesto) * num(a.avance_porcentaje), 0) / pesoContrato
      : null

  const estadoDe = (contratado: number, facturado: number, avance: number | null, enBorrador: number): EstadoLinea => {
    const dif = facturado - contratado
    if (Math.abs(dif) <= TOLERANCIA) return "cuadra"
    if (dif > TOLERANCIA) return "sobrefacturado"
    if (enBorrador > 0 && Math.abs(facturado + enBorrador - contratado) <= TOLERANCIA) return "en_borrador"
    const terminado = obraTerminada || (avance != null && avance >= 99.5)
    return terminado ? "sin_facturar" : "en_curso"
  }

  const lineas: LineaAud[] = []
  const push = (
    clave: string,
    grupo: string,
    codigo: string | null,
    nombre: string,
    contratado: number,
    facturado: number,
    avance: number | null,
    enBorrador = 0
  ) => {
    contratado = r2(contratado)
    facturado = r2(facturado)
    enBorrador = r2(enBorrador)
    if (contratado === 0 && facturado === 0) return
    lineas.push({
      clave,
      grupo,
      codigo,
      nombre,
      contratado,
      facturado,
      diferencia: r2(facturado - contratado),
      estado: estadoDe(contratado, facturado, avance, enBorrador),
      avancePct: avance,
      referencias: refs.get(clave) ?? [],
      enBorrador,
      referenciasBorrador: enBorrador > 0 ? refsD.get(clave) ?? [] : [],
    })
  }

  // Actividades del contrato
  const ordenadas = [...actContrato].sort((a, b) => (a.codigo ?? "").localeCompare(b.codigo ?? "", undefined, { numeric: true }))
  for (const a of ordenadas) {
    push(
      `act-${a.id}`,
      a.disciplina_presupuesto ?? "Otras actividades",
      a.codigo,
      a.nombre,
      num(a.costo_presupuesto),
      valorEstimacionActividad(a) + (asigAct.get(a.id) ?? 0),
      num(a.avance_porcentaje),
      valorBorradorActividad(a)
    )
  }
  push("indirectos", "Costos indirectos y utilidad", null, "Costos indirectos", e.indirectosContratados, indBilled + asigInd, avanceProyecto, indD)
  const utilidadContratada = Math.max(venta - base, 0)
  push("utilidad", "Costos indirectos y utilidad", null, "Utilidad del contratista", utilidadContratada, utilBilled + asigUtil, avanceProyecto, utilD)

  // Change Orders
  for (const co of e.changeOrders) {
    const prefijo = co.numero ? `Change Order ${co.numero} —` : null
    const delGrupo = prefijo ? coGrupos.filter((g) => g.texto.startsWith(prefijo)).reduce((s, g) => s + g.bruto, 0) : 0
    const susActs = facturables.filter((a) => coDeActividad.get(a.id) === co.id)
    const porCodigo = susActs
      .filter((a) => !enTablaCO.has(a.id))
      .reduce((s, a) => s + valorEstimacionActividad(a), 0)
    const peso = susActs.reduce((s, a) => s + num(a.costo_presupuesto), 0)
    const avance =
      peso > 0 ? susActs.reduce((s, a) => s + num(a.costo_presupuesto) * num(a.avance_porcentaje), 0) / peso : null
    push(
      `co-${co.id}`,
      "Change Orders",
      co.numero,
      co.titulo,
      num(co.impacto_costo),
      delGrupo + porCodigo + (asigCO.get(co.id) ?? 0),
      avance,
      (prefijo ? coGruposD.filter((g) => g.texto.startsWith(prefijo)).reduce((s, g) => s + g.bruto, 0) : 0) +
        susActs.filter((a) => !enTablaCO.has(a.id)).reduce((s, a) => s + valorBorradorActividad(a), 0)
    )
  }

  // Facturado que no se puede ligar a nada del contrato
  if (sinDesglose > TOLERANCIA) {
    push("sin-desglose", "Sin clasificar", null, "Estimaciones antiguas sin desglose por actividad", 0, sinDesglose, null)
    const l = lineas[lineas.length - 1]
    l.estado = "sin_asignar"
    hallazgos.push({
      nivel: "aviso",
      texto: `Hay estimaciones antiguas sin desglose por actividad por ${fmt(sinDesglose)}: no se pueden comparar contra el contrato línea por línea.`,
    })
  }
  if (asigOtro > TOLERANCIA) {
    push("otros", "Fuera de contrato", null, "Conceptos fuera del contrato (asignados a mano)", 0, asigOtro, null)
  }

  // ── Anticipos ──
  const anticipos = clasif.filter((c) => c.tipo === "anticipo" || c.tipo === "anticipo_co").reduce((s, c) => s + c.monto, 0)
  const amortEst = clasif.filter((c) => c.tipo === "estimacion").reduce((s, c) => s + c.amortizacion, 0)
  const amortManual = clasif
    .filter((c) => c.tipo === "manual" && c.asignado > 0)
    .reduce((s, c) => s + Math.max(c.asignado - c.monto, 0), 0)
  const amortizado = r2(amortEst + amortManual)
  const saldoAnticipo = r2(anticipos - amortizado)

  // ── Totales ──
  const sumaContrato = r2(actContrato.reduce((s, a) => s + num(a.costo_presupuesto), 0) + e.indirectosContratados + utilidadContratada)
  const sumaCO = e.changeOrders.reduce((s, c) => s + num(c.impacto_costo), 0)
  const contratado = r2(venta + sumaCO)
  const valorFacturado = r2(lineas.reduce((s, l) => s + l.facturado, 0))
  const facturadoDinero = r2(clasif.reduce((s, c) => s + c.monto, 0))
  const cobrado = r2(clasif.reduce((s, c) => s + c.cobrado, 0))

  // ── Hallazgos ──
  if (Math.abs(venta - sumaContrato) > TOLERANCIA && venta > 0) {
    hallazgos.push({
      nivel: "aviso",
      texto: `El presupuesto de venta (${fmt(venta)}) no coincide con la suma de actividades + indirectos + utilidad (${fmt(sumaContrato)}): diferencia de ${fmt(venta - sumaContrato)}.`,
    })
  }
  for (const l of lineas) {
    if (l.estado === "sobrefacturado") {
      hallazgos.push({
        nivel: "error",
        texto: `${l.codigo ? l.codigo + " — " : ""}${l.nombre}: facturado ${fmt(l.facturado)} contra ${fmt(l.contratado)} contratado (${fmt(l.diferencia)} de más). Posible doble cobro.`,
      })
    } else if (l.estado === "sin_facturar") {
      hallazgos.push({
        nivel: "error",
        texto: `${l.codigo ? l.codigo + " — " : ""}${l.nombre}: falta facturar ${fmt(-l.diferencia)} de ${fmt(l.contratado)} contratado.`,
      })
    }
  }
  for (const c of clasif) {
    if (c.sinCobertura) {
      hallazgos.push({
        nivel: "error",
        texto: `La factura manual ${c.numero ?? "(sin número)"} por ${fmt(c.monto)} no tiene asignado qué actividades cubre. Asígnala para poder auditarla.`,
      })
    } else if (c.tipo === "manual" && c.asignado < c.monto - TOLERANCIA) {
      hallazgos.push({
        nivel: "error",
        texto: `La factura ${c.numero ?? "(sin número)"} cobra ${fmt(c.monto)} pero solo tiene asignado ${fmt(c.asignado)} de valor de trabajo.`,
      })
    }
  }
  if (Math.abs(saldoAnticipo) > TOLERANCIA) {
    if (saldoAnticipo > 0) {
      hallazgos.push({
        nivel: obraTerminada ? "error" : "info",
        texto: `Anticipo pendiente de amortizar: ${fmt(saldoAnticipo)} (cobrado ${fmt(anticipos)}, amortizado ${fmt(amortizado)}).${obraTerminada ? " Al terminar la obra debe quedar en $0." : ""}`,
      })
    } else {
      hallazgos.push({
        nivel: "error",
        texto: `Se amortizó ${fmt(-saldoAnticipo)} más de lo cobrado como anticipo (cobrado ${fmt(anticipos)}, amortizado ${fmt(amortizado)}).`,
      })
    }
  }
  if (borradores.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      texto: `${borradores.length} estimación(es) en borrador por ${fmt(borradores.reduce((s, b) => s + b.monto, 0))} todavía no aprobada(s): no cuentan en la auditoría.`,
    })
  }
  const vencidas = clasif.filter((c) => c.estado === "vencida")
  if (vencidas.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      texto: `${vencidas.length} factura(s) vencida(s) sin cobrar: ${vencidas.map((v) => v.numero ?? "s/n").join(", ")}.`,
    })
  }

  const hayErrores = hallazgos.some((h) => h.nivel === "error")
  const veredicto: ResultadoAuditoria["veredicto"] = hayErrores ? "no_cuadra" : obraTerminada ? "cuadra" : "en_curso"

  return {
    veredicto,
    obraTerminada,
    lineas,
    facturas: clasif,
    borradores,
    hallazgos,
    totales: {
      contratado,
      valorFacturado,
      diferencia: r2(contratado - valorFacturado),
      facturadoDinero,
      cobrado,
      porCobrar: r2(facturadoDinero - cobrado),
      anticipos: r2(anticipos),
      amortizado,
      saldoAnticipo,
    },
  }
}
