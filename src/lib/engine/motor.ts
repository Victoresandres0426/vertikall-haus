// ============================================================
// Motor de reglas — orquestación (I/O con Supabase)
// ============================================================
// Punto de entrada único: ejecutarMotorDiario(supabase, proyectoId).
// Se dispara desde reporte-diario/actions.ts justo después de que
// el capataz guarda su reporte del día (spec §5, pasos 3–7):
// recalcula desviaciones, genera/actualiza alertas y guarda un
// snapshot de IIDP para el proyecto.
//
// Es una v1 basada en reglas explícitas (spec §19). Incluye cálculo
// de ruta crítica (CPM) sobre dependencias_actividad: en cada corrida
// se recalculan es_critica/holgura_dias de todas las actividades del
// proyecto y se guardan de vuelta en la tabla (ver cpm.ts).

import { evaluarCronograma, evaluarCosto, type ActividadParaMotor } from "./reglas"
import { calcularIIDP, calcularTendencia, type IIDPInputs } from "./iidp"
import { agregarRendimiento, type ActividadPlanRendimiento, type TrabajadorDia } from "./rendimiento"
import { umbralesDesdeConfig, pesosDesdeConfig, type ConfiguracionEmpresa } from "./types"
import { calcularRutaCritica, diasHabilesEntre, sumarDiasHabiles, type ActividadCPM, type DependenciaCPM } from "./cpm"
import { procesarEnLotes } from "@/lib/utils"
import { revalidatePath } from "next/cache"
import { evaluarAlertasMateriales } from "@/lib/materiales/alertas"
import {
  evaluarDecision,
  mejorAlternativaConocida,
  calcularConfianza,
  type DecisionParaEvaluar,
  type EstadisticaAlternativa,
} from "./conocimiento"
import type { AlertaGenerada } from "./types"

// Los clientes de Supabase (server.ts / client.ts) no se generan aquí
// con un tipo Database (no existe codegen en este proyecto todavía),
// así que se acepta el cliente sin tipar en el límite de este módulo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySupabase = any

export type ResultadoMotor = {
  alertas_creadas: number
  alertas_actualizadas: number
  alertas_resueltas: number
  iidp: { score_total: number; tendencia: string } | null
  ruta_critica: { actividades_criticas: number; actividades_actualizadas: number; actividades_reprogramadas: number } | null
  conocimiento: { decisiones_evaluadas: number } | null
  errores: string[]
}

function hoyISO(fecha: Date): string {
  return fecha.toISOString().slice(0, 10)
}

export async function ejecutarMotorDiario(
  supabase: AnySupabase,
  proyectoId: string,
  fecha: Date = new Date()
): Promise<ResultadoMotor> {
  const errores: string[] = []
  const resultado: ResultadoMotor = {
    alertas_creadas: 0,
    alertas_actualizadas: 0,
    alertas_resueltas: 0,
    iidp: null,
    ruta_critica: null,
    conocimiento: null,
    errores,
  }

  // ── 1. Configuración de la empresa (umbrales, pesos IIDP) ────
  const { data: proyecto, error: errProyecto } = await supabase
    .from("proyectos")
    .select("id, empresa_id")
    .eq("id", proyectoId)
    .single()

  if (errProyecto || !proyecto) {
    errores.push("No se pudo cargar el proyecto para ejecutar el motor")
    return resultado
  }

  const { data: empresa } = await supabase
    .from("empresas")
    .select("configuracion")
    .eq("id", proyecto.empresa_id)
    .single()

  const config = (empresa?.configuracion ?? {}) as ConfiguracionEmpresa
  const umbrales = umbralesDesdeConfig(config)
  const pesos = pesosDesdeConfig(config)

  // ── 2. Actividades activas del proyecto ───────────────────────
  const { data: actividadesRaw, error: errAct } = await supabase
    .from("actividades")
    .select(
      "id, proyecto_id, codigo, nombre, fecha_inicio_plan, fecha_fin_plan, duracion_plan_dias, avance_porcentaje, costo_presupuesto, costo_real, es_critica, estado, holgura_dias"
    )
    .eq("proyecto_id", proyectoId)
    .eq("activa", true)

  if (errAct) {
    errores.push(`Error leyendo actividades: ${errAct.message}`)
    return resultado
  }

  const actividades: ActividadParaMotor[] = ((actividadesRaw ?? []) as any[]).map((a: any) => ({
    id: a.id,
    proyecto_id: a.proyecto_id,
    codigo: a.codigo,
    nombre: a.nombre,
    fecha_inicio_plan: a.fecha_inicio_plan,
    fecha_fin_plan: a.fecha_fin_plan,
    duracion_plan_dias: a.duracion_plan_dias,
    avance_porcentaje: Number(a.avance_porcentaje ?? 0),
    costo_presupuesto: Number(a.costo_presupuesto ?? 0),
    costo_real: Number(a.costo_real ?? 0),
    es_critica: !!a.es_critica,
    estado: a.estado,
  }))

  // ── 2b. Ruta crítica (CPM) sobre las dependencias del proyecto ────
  try {
    const actividadIds = actividades.map((a) => a.id)
    const { data: depsRaw, error: errDeps } = await supabase
      .from("dependencias_actividad")
      .select("actividad_id, predecesora_id, tipo, lag_dias")
      .in("actividad_id", actividadIds)

    if (errDeps) {
      errores.push(`Error leyendo dependencias para ruta crítica: ${errDeps.message}`)
    } else {
      const actividadesCPM: ActividadCPM[] = actividades.map((a) => ({
        id: a.id,
        fecha_inicio_plan: a.fecha_inicio_plan,
        fecha_fin_plan: a.fecha_fin_plan,
        duracion_plan_dias: a.duracion_plan_dias,
      }))
      const dependenciasCPM: DependenciaCPM[] = ((depsRaw ?? []) as any[]).map((d: any) => ({
        actividad_id: d.actividad_id,
        predecesora_id: d.predecesora_id,
        tipo: d.tipo,
        lag_dias: d.lag_dias ?? 0,
      }))

      const cpm = calcularRutaCritica(actividadesCPM, dependenciasCPM)

      // Solo reprogramamos actividades que YA tenían ambas fechas
      // cargadas -- si una actividad nunca tuvo plan (ej. una partida
      // "por definir" o de un change order aún sin fecha), no le vamos a
      // inventar una fecha solo porque el CPM necesitó un valor de
      // partida (usa "hoy" como piso interno para esos casos).
      const teniaFechas = new Map(actividades.map((a) => [a.id, a.fecha_inicio_plan !== null && a.fecha_fin_plan !== null]))
      const holguraAnteriorPorId = new Map(((actividadesRaw ?? []) as any[]).map((a: any) => [a.id, a.holgura_dias]))

      let criticas = 0
      let actualizadas = 0
      let reprogramadas = 0

      // Antes esto hacía un await secuencial por actividad -- con ~100
      // actividades por proyecto eso son ~100 idas y vueltas a Supabase,
      // UNA POR CADA CORRIDA DEL MOTOR (que se dispara tras cada reporte
      // diario, y también tras el backfill de Excel). Cada actividad es
      // independiente, así que ahora se arma la lista de actualizaciones
      // pendientes y se procesan en lotes de 10 en paralelo (procesarEnLotes
      // -- disparar TODAS a la vez de un solo golpe puede agotar el pool de
      // conexiones del proyecto de Supabase y dejar varias esperando un
      // turno que nunca llega). También se deja de forzar una escritura
      // cuando NADA cambió (antes el branch "else" actualizaba
      // holgura_dias en cada corrida aunque fuera idéntica a la que ya
      // tenía la actividad).
      type PendienteCPM = {
        actividadId: string
        codigo: string
        cambios: Record<string, unknown>
        esReprogramacion: boolean
      }
      const pendientesCPM: PendienteCPM[] = []
      for (const a of actividades) {
        const r = cpm.get(a.id)
        if (!r) continue
        if (r.es_critica) criticas++

        const puedeReprogramar = teniaFechas.get(a.id) === true

        // Reprogramación en cascada: si esta actividad depende de otra que
        // se movió (o si su propia fecha manual quedaba antes de lo que
        // sus predecesoras permiten), el pase hacia adelante del CPM ya
        // calculó la fecha más temprana factible -- la persistimos de
        // vuelta en fecha_inicio_plan/fecha_fin_plan para que el
        // cronograma completo (Gantt, alertas, etc.) quede consistente,
        // no solo el indicador es_critica/holgura.
        // Si el inicio no se movió, se respetan las fechas que puso el usuario
        // (p. ej. al acortar/alargar una barra en el Gantt). Si el inicio sí se
        // movió por una predecesora, el fin se corre conservando la duración
        // hábil que tenía la actividad.
        let inicioFinal = a.fecha_inicio_plan
        let finFinal = a.fecha_fin_plan
        if (puedeReprogramar && a.fecha_inicio_plan !== r.fecha_inicio_calculada) {
          inicioFinal = r.fecha_inicio_calculada
          const spanHabil = Math.max(
            0,
            diasHabilesEntre(new Date(String(a.fecha_inicio_plan).slice(0, 10)), new Date(String(a.fecha_fin_plan).slice(0, 10)))
          )
          finFinal = sumarDiasHabiles(new Date(r.fecha_inicio_calculada), spanHabil).toISOString().slice(0, 10)
        }
        const fechaCambio =
          puedeReprogramar && (a.fecha_inicio_plan !== inicioFinal || a.fecha_fin_plan !== finFinal)
        const cambioEstado = a.es_critica !== r.es_critica
        const holguraCambio = holguraAnteriorPorId.get(a.id) !== r.holgura_dias

        // Sobrescribe en memoria para que las alertas de este mismo ciclo
        // (más abajo) usen los valores recién calculados, no los viejos.
        a.es_critica = r.es_critica
        if (puedeReprogramar) {
          a.fecha_inicio_plan = inicioFinal
          a.fecha_fin_plan = finFinal
        }

        if (!cambioEstado && !fechaCambio && !holguraCambio) continue // nada que guardar

        if (cambioEstado || fechaCambio) {
          if (fechaCambio) reprogramadas++
          actualizadas++
          pendientesCPM.push({
            actividadId: a.id,
            codigo: a.codigo,
            esReprogramacion: true,
            cambios: {
              es_critica: r.es_critica,
              holgura_dias: r.holgura_dias,
              ...(fechaCambio ? { fecha_inicio_plan: inicioFinal, fecha_fin_plan: finFinal } : {}),
            },
          })
        } else {
          pendientesCPM.push({
            actividadId: a.id,
            codigo: a.codigo,
            esReprogramacion: false,
            cambios: { holgura_dias: r.holgura_dias },
          })
        }
      }
      await procesarEnLotes(pendientesCPM, 10, async (p) => {
        const { error: errUpd } = await supabase.from("actividades").update(p.cambios).eq("id", p.actividadId)
        if (errUpd) {
          errores.push(
            `Error guardando ${p.esReprogramacion ? "ruta crítica" : "holgura"} de ${p.codigo}: ${errUpd.message}`
          )
        }
      })
      resultado.ruta_critica = { actividades_criticas: criticas, actividades_actualizadas: actualizadas, actividades_reprogramadas: reprogramadas }
    }
  } catch (e) {
    errores.push(`Error calculando ruta crítica: ${e instanceof Error ? e.message : String(e)}`)
  }

  // ── 2c. Fin estimado (forecast) del proyecto = la fecha de fin más
  // tardía entre sus actividades activas, ya con el cronograma recalculado.
  try {
    // Para actividades críticas en curso y atrasadas se proyecta el fin según
    // su ritmo real (avance / días transcurridos); si no, se usa la fecha plan.
    const DIA = 86400000
    const hoyMs = new Date(hoyISO(fecha) + "T00:00:00Z").getTime()
    const finales = actividades
      .filter((a) => a.estado !== "cancelada" && a.fecha_fin_plan)
      .map((a) => {
        const finPlan = String(a.fecha_fin_plan).slice(0, 10)
        if (!a.es_critica || a.estado === "completada" || a.avance_porcentaje >= 100 || !a.fecha_inicio_plan) return finPlan
        const finPlanMs = new Date(finPlan + "T00:00:00Z").getTime()
        const inicioMs = new Date(String(a.fecha_inicio_plan).slice(0, 10) + "T00:00:00Z").getTime()
        if (hoyMs <= inicioMs || hoyMs <= finPlanMs) return finPlan // aún no hay atraso medible
        const transcurridos = Math.max(1, Math.round((hoyMs - inicioMs) / DIA))
        const ritmo = a.avance_porcentaje / transcurridos // % por día
        const restantes = ritmo > 0 ? Math.ceil((100 - a.avance_porcentaje) / ritmo) : transcurridos
        const proyectado = new Date(hoyMs + restantes * DIA).toISOString().slice(0, 10)
        return proyectado > finPlan ? proyectado : finPlan
      })
    if (finales.length > 0) {
      const forecast = finales.reduce((m, f) => (f > m ? f : m))
      const { error: errFc } = await supabase
        .from("proyectos")
        .update({ fecha_fin_forecast: forecast })
        .eq("id", proyectoId)
      if (errFc) errores.push(`Error guardando fin estimado: ${errFc.message}`)
      else {
        try {
          revalidatePath(`/proyectos/${proyectoId}`)
          revalidatePath("/proyectos")
          revalidatePath("/dashboard")
        } catch {
          // fuera de un contexto de servidor de Next (ej. script): se ignora
        }
      }
    }
  } catch (e) {
    errores.push(`Error calculando fin estimado: ${e instanceof Error ? e.message : String(e)}`)
  }

  // ── 2d. Alertas de materiales (compra anticipada depende de las fechas de
  // cada división, así que se re-evalúan cada vez que cambia el cronograma) ──
  try {
    await evaluarAlertasMateriales(supabase, proyectoId)
  } catch (e) {
    errores.push(`Error evaluando alertas de materiales: ${e instanceof Error ? e.message : String(e)}`)
  }

  // ── 3. Señales cualitativas del reporte de hoy (incidencias/bloqueos) ─
  const { data: reporteHoy } = await supabase
    .from("reportes_diarios")
    .select("id")
    .eq("proyecto_id", proyectoId)
    .eq("fecha", hoyISO(fecha))

  const reporteIds = ((reporteHoy ?? []) as any[]).map((r: any) => r.id)
  const señalesPorActividad = new Map<string, { incidencias?: string; bloqueos?: string }>()

  if (reporteIds.length > 0) {
    const { data: avancesHoy } = await supabase
      .from("avance_diario")
      .select("actividad_id, incidencias, bloqueos")
      .in("reporte_id", reporteIds)

    for (const av of (avancesHoy ?? []) as any[]) {
      señalesPorActividad.set(av.actividad_id, {
        incidencias: av.incidencias ?? undefined,
        bloqueos: av.bloqueos ?? undefined,
      })
    }
  }

  for (const a of actividades) {
    const s = señalesPorActividad.get(a.id)
    a.incidencias_recientes = s?.incidencias ?? null
    a.bloqueos_recientes = s?.bloqueos ?? null
  }

  // ── 3b. Conocimiento histórico: ¿qué alternativa le ha funcionado a
  // ESTA empresa en el pasado para cada tipo de alerta? (spec §9) ────
  let mejorCronograma: string | null = null
  let mejorCosto: string | null = null
  try {
    const { data: conocimientoRaw } = await supabase
      .from("conocimiento_historico")
      .select("datos")
      .eq("empresa_id", proyecto.empresa_id)
      .eq("tipo", "efectividad_alternativa")

    const estadisticas: EstadisticaAlternativa[] = ((conocimientoRaw ?? []) as any[])
      .map((c: any) => c.datos)
      .filter((d: any) => d && d.tipo_alerta && d.alternativa)
      .map((d: any) => ({
        tipo_alerta: d.tipo_alerta,
        alternativa: d.alternativa,
        exitos: Number(d.exitos ?? 0),
        total: Number(d.total ?? 0),
      }))

    mejorCronograma = mejorAlternativaConocida(estadisticas, "cronograma")
    mejorCosto = mejorAlternativaConocida(estadisticas, "costo")
  } catch (e) {
    errores.push(`Error leyendo conocimiento histórico: ${e instanceof Error ? e.message : String(e)}`)
  }

  // ── 4. Evaluar cada actividad y armar el conjunto de alertas vigentes ─
  const alertasVigentes: AlertaGenerada[] = []
  for (const a of actividades) {
    const alertaCronograma = evaluarCronograma(a, fecha, umbrales, mejorCronograma)
    if (alertaCronograma) alertasVigentes.push(alertaCronograma)

    const alertaCosto = evaluarCosto(a, umbrales, mejorCosto)
    if (alertaCosto) alertasVigentes.push(alertaCosto)
  }

  // ── 5. Sincronizar contra alertas activas existentes (crear/actualizar/resolver) ─
  const { data: alertasActivasRaw } = await supabase
    .from("alertas")
    .select("id, actividad_id, tipo, estado, decision_tomada_id")
    .eq("proyecto_id", proyectoId)
    .in("estado", ["activa", "en_revision"])
    // Las alertas de materiales (sobreconsumo / compras) las gestiona su
    // propio evaluador (lib/materiales/alertas.ts) -- el motor no debe
    // resolverlas por no ser suyas.
    .not("tipo", "like", "material_%")

  const alertasActivas = (alertasActivasRaw ?? []) as any[]
  const clave = (actividadId: string, tipo: string) => `${actividadId}::${tipo}`

  // Alertas que una persona archivó (migración 170): el motor no debe volver a
  // crearlas mientras la situación no empeore (ej. archivada en amarillo y
  // ahora está en rojo sí se vuelve a avisar). Si la columna aún no existe,
  // la consulta falla y simplemente no se suprime nada.
  const rangoNivel: Record<string, number> = { verde: 0, amarillo: 1, rojo: 2 }
  const archivadasPorClave = new Map<string, number>()
  {
    const { data: archivadasRaw, error: errArch } = await supabase
      .from("alertas")
      .select("actividad_id, tipo, nivel")
      .eq("proyecto_id", proyectoId)
      .eq("archivada", true)
      .not("tipo", "like", "material_%")
    if (!errArch) {
      for (const al of (archivadasRaw ?? []) as any[]) {
        const k = clave(al.actividad_id, al.tipo)
        archivadasPorClave.set(k, Math.max(archivadasPorClave.get(k) ?? 0, rangoNivel[al.nivel] ?? 0))
      }
    }
  }
  const activasPorClave = new Map<string, any>(
    alertasActivas.map((al: any) => [clave(al.actividad_id, al.tipo), al])
  )
  const vigentesClaves = new Set(alertasVigentes.map((al) => clave(al.actividad_id, al.tipo)))

  for (const nueva of alertasVigentes) {
    const existente = activasPorClave.get(clave(nueva.actividad_id, nueva.tipo))
    if (existente) {
      const { error } = await supabase
        .from("alertas")
        .update({
          nivel: nueva.nivel,
          titulo: nueva.titulo,
          que_ocurrio: nueva.que_ocurrio,
          causa_probable: nueva.causa_probable,
          desviacion_actual: nueva.desviacion_actual,
          proyeccion_sin_accion: nueva.proyeccion_sin_accion,
          impacto_sucesoras: nueva.impacto_sucesoras,
          impacto_financiero: nueva.impacto_financiero,
          fecha_limite_accion: nueva.fecha_limite_accion,
          rol_que_decide: nueva.rol_que_decide,
          alternativas: nueva.alternativas,
          recomendacion: nueva.recomendacion,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existente.id)
      if (error) errores.push(`Error actualizando alerta: ${error.message}`)
      else resultado.alertas_actualizadas++
    } else {
      const nivelArchivado = archivadasPorClave.get(clave(nueva.actividad_id, nueva.tipo))
      if (nivelArchivado !== undefined && (rangoNivel[nueva.nivel] ?? 0) <= nivelArchivado) continue
      const { error } = await supabase.from("alertas").insert({
        proyecto_id: nueva.proyecto_id,
        actividad_id: nueva.actividad_id,
        tipo: nueva.tipo,
        nivel: nueva.nivel,
        estado: "activa",
        titulo: nueva.titulo,
        que_ocurrio: nueva.que_ocurrio,
        causa_probable: nueva.causa_probable,
        desviacion_actual: nueva.desviacion_actual,
        proyeccion_sin_accion: nueva.proyeccion_sin_accion,
        impacto_sucesoras: nueva.impacto_sucesoras,
        impacto_financiero: nueva.impacto_financiero,
        fecha_limite_accion: nueva.fecha_limite_accion,
        rol_que_decide: nueva.rol_que_decide,
        alternativas: nueva.alternativas,
        recomendacion: nueva.recomendacion,
      })
      if (error) errores.push(`Error creando alerta: ${error.message}`)
      else resultado.alertas_creadas++
    }
  }

  // Alertas que ya no aplican (la desviación desapareció) → resolver
  for (const activa of alertasActivas) {
    if (!vigentesClaves.has(clave(activa.actividad_id, activa.tipo))) {
      const ahora = new Date().toISOString()
      let { error } = await supabase
        .from("alertas")
        .update({
          estado: "resuelta",
          updated_at: ahora,
          cerrada_at: ahora,
          resultado: activa.decision_tomada_id ? "resuelta_con_accion" : "resuelta_sola",
        })
        .eq("id", activa.id)
      if (error) {
        // Migración 170 aún no corrida: se resuelve sin los datos de historial.
        const reintento = await supabase
          .from("alertas")
          .update({ estado: "resuelta", updated_at: ahora })
          .eq("id", activa.id)
        error = reintento.error
      }
      if (error) errores.push(`Error resolviendo alerta: ${error.message}`)
      else resultado.alertas_resueltas++
    }
  }

  // ── 5b. Evaluar decisiones pendientes y alimentar el conocimiento
  // histórico con el resultado (spec §9 — cierra el loop de aprendizaje) ─
  try {
    // OJO: "decisiones" y "alertas" tienen DOS relaciones cruzadas
    // (decisiones.alerta_id -> alertas.id, y alertas.decision_tomada_id
    // -> decisiones.id). Sin el hint "!alerta_id", PostgREST no sabe
    // cuál de las dos usar para el embed y la consulta falla con
    // "more than one relationship found" -- por eso se especifica
    // explícitamente la columna de la relación que se quiere seguir.
    const { data: decisionesPendientesRaw, error: errDecisiones } = await supabase
      .from("decisiones")
      .select("id, fecha_decision, alternativa_seleccionada, alerta_id, alertas!alerta_id ( tipo, estado )")
      .eq("proyecto_id", proyectoId)
      .is("resultado_fecha", null)

    if (errDecisiones) {
      errores.push(`Error leyendo decisiones pendientes: ${errDecisiones.message}`)
    }

    let decisionesEvaluadas = 0
    const cambiosConocimiento = new Map<string, { tipo_alerta: string; alternativa: string; exito: boolean }[]>()

    for (const d of (decisionesPendientesRaw ?? []) as any[]) {
      if (!d.alertas || !d.alternativa_seleccionada) continue
      const paraEvaluar: DecisionParaEvaluar = {
        id: d.id,
        fecha_decision: d.fecha_decision,
        alternativa_seleccionada: d.alternativa_seleccionada,
        tipo_alerta: d.alertas.tipo,
        alerta_estado: d.alertas.estado,
      }
      const resultado_ = evaluarDecision(paraEvaluar, fecha)
      if (!resultado_) continue // todavía es pronto, o la alerta fue descartada

      const { error: errUpdDecision } = await supabase
        .from("decisiones")
        .update({
          resultado_observado: resultado_.resultado_observado,
          resultado_fecha: resultado_.resultado_fecha,
          prediccion_fue_correcta: resultado_.prediccion_fue_correcta,
          aprendizaje: resultado_.aprendizaje,
          updated_at: new Date().toISOString(),
        })
        .eq("id", d.id)

      if (errUpdDecision) {
        errores.push(`Error actualizando decisión: ${errUpdDecision.message}`)
        continue
      }
      decisionesEvaluadas++

      const clave_ = `${d.alertas.tipo}::${d.alternativa_seleccionada}`
      if (!cambiosConocimiento.has(clave_)) cambiosConocimiento.set(clave_, [])
      cambiosConocimiento.get(clave_)!.push({
        tipo_alerta: d.alertas.tipo,
        alternativa: d.alternativa_seleccionada,
        exito: resultado_.prediccion_fue_correcta,
      })
    }

    if (cambiosConocimiento.size > 0) {
      const { data: existentesRaw } = await supabase
        .from("conocimiento_historico")
        .select("id, datos")
        .eq("empresa_id", proyecto.empresa_id)
        .eq("tipo", "efectividad_alternativa")

      const existentes = (existentesRaw ?? []) as any[]

      for (const [, cambios] of cambiosConocimiento) {
        const { tipo_alerta, alternativa } = cambios[0]
        const nuevosExitos = cambios.filter((c) => c.exito).length
        const nuevoTotal = cambios.length

        const existente = existentes.find(
          (e: any) => e.datos?.tipo_alerta === tipo_alerta && e.datos?.alternativa === alternativa
        )

        if (existente) {
          const exitos = Number(existente.datos.exitos ?? 0) + nuevosExitos
          const total = Number(existente.datos.total ?? 0) + nuevoTotal
          const { error: errUpdConoc } = await supabase
            .from("conocimiento_historico")
            .update({
              datos: { tipo_alerta, alternativa, exitos, total },
              confianza: calcularConfianza(exitos, total),
              veces_observado: total,
              ultima_observacion: hoyISO(fecha),
              descripcion: `Alternativa "${alternativa}" para alertas de ${tipo_alerta}: ${exitos}/${total} casos exitosos.`,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existente.id)
          if (errUpdConoc) errores.push(`Error actualizando conocimiento histórico: ${errUpdConoc.message}`)
        } else {
          const { error: errInsConoc } = await supabase.from("conocimiento_historico").insert({
            empresa_id: proyecto.empresa_id,
            tipo: "efectividad_alternativa",
            entidad_tipo: "alternativa",
            descripcion: `Alternativa "${alternativa}" para alertas de ${tipo_alerta}: ${nuevosExitos}/${nuevoTotal} casos exitosos.`,
            datos: { tipo_alerta, alternativa, exitos: nuevosExitos, total: nuevoTotal },
            confianza: calcularConfianza(nuevosExitos, nuevoTotal),
            veces_observado: nuevoTotal,
            ultima_observacion: hoyISO(fecha),
          })
          if (errInsConoc) errores.push(`Error creando conocimiento histórico: ${errInsConoc.message}`)
        }
      }
    }

    resultado.conocimiento = { decisiones_evaluadas: decisionesEvaluadas }
  } catch (e) {
    errores.push(`Error evaluando decisiones/conocimiento: ${e instanceof Error ? e.message : String(e)}`)
  }

  // ── 6. Calcular IIDP del día ───────────────────────────────────
  try {
    const iidpInputs = await construirInputsIIDP(supabase, proyectoId, proyecto.empresa_id, fecha, actividades)
    const calculo = calcularIIDP(iidpInputs, pesos)

    const { data: snapshotAyer } = await supabase
      .from("iidp_snapshots")
      .select("score_total")
      .eq("proyecto_id", proyectoId)
      .lt("fecha", hoyISO(fecha))
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle()

    const tendencia = calcularTendencia(calculo.score_total, snapshotAyer?.score_total ?? null)

    const { error: errSnapshot } = await supabase.from("iidp_snapshots").upsert(
      {
        proyecto_id: proyectoId,
        fecha: hoyISO(fecha),
        score_total: calculo.score_total,
        score_cronograma: calculo.score_cronograma,
        score_finanzas: calculo.score_finanzas,
        score_productividad: calculo.score_productividad,
        score_calidad: calculo.score_calidad,
        score_logistica: calculo.score_logistica,
        score_gestion: calculo.score_gestion,
        // Se guardan los totales CRUDOS del día (no el %) para poder
        // acumularlos con SUM() en corridas futuras sin releer toda la
        // asistencia histórica -- ver construirInputsIIDP más abajo.
        horas_reales_dia: iidpInputs.horasRealesDia,
        horas_equivalentes_plan_dia: iidpInputs.horasEquivalentesPlanDia,
        detalle: calculo.detalle,
        tendencia,
      },
      { onConflict: "proyecto_id,fecha" }
    )

    if (errSnapshot) errores.push(`Error guardando IIDP: ${errSnapshot.message}`)
    else resultado.iidp = { score_total: calculo.score_total, tendencia }
  } catch (e) {
    errores.push(`Error calculando IIDP: ${e instanceof Error ? e.message : String(e)}`)
  }

  return resultado
}

async function construirInputsIIDP(
  supabase: AnySupabase,
  proyectoId: string,
  empresaId: string,
  fecha: Date,
  actividades: ActividadParaMotor[]
): Promise<IIDPInputs> {
  // Rendimiento real vs. plan de hoy: las horas reales de cada
  // trabajador salen de asistencia_diaria (horas_regulares + horas_extra
  // -- es la misma fuente con la que se le paga, así que es confiable).
  // NO se usa la columna horas de asistencia_actividad_diaria como total
  // trabajado: esa columna solo reparte el COSTO entre actividades y en
  // la práctica queda en 0 para quien cobra a destajo por cantidad (ver
  // nota en lib/engine/rendimiento.ts). De asistencia_actividad_diaria
  // solo se usa avance_cantidad por actividad (migración 054), comparado
  // contra el ritmo planeado de cada una (cantidad_objetivo/
  // duracion_plan_dias/personal_planeado, migración 070).
  const { data: reportesHoy } = await supabase
    .from("reportes_diarios")
    .select("id")
    .eq("proyecto_id", proyectoId)
    .eq("fecha", hoyISO(fecha))

  const reporteIdsHoy = ((reportesHoy ?? []) as any[]).map((r: any) => r.id)
  let horasRealesDia = 0
  let horasEquivalentesPlanDia = 0

  if (reporteIdsHoy.length > 0) {
    const [{ data: asistenciaHoy }, { data: asistenciaActividad }] = await Promise.all([
      supabase
        .from("asistencia_diaria")
        .select("trabajador_id, horas_regulares, horas_extra")
        .in("reporte_id", reporteIdsHoy),
      supabase
        .from("asistencia_actividad_diaria")
        .select("trabajador_id, actividad_id, avance_cantidad")
        .in("reporte_id", reporteIdsHoy),
    ])

    const actividadIdsHoy = Array.from(
      new Set(((asistenciaActividad ?? []) as any[]).map((a: any) => a.actividad_id))
    )

    const actividadesPlan = new Map<string, ActividadPlanRendimiento>()
    if (actividadIdsHoy.length > 0) {
      const { data: actividadesPlanRaw } = await supabase
        .from("actividades")
        .select("id, cantidad_objetivo, duracion_plan_dias, personal_planeado")
        .in("id", actividadIdsHoy)

      for (const a of (actividadesPlanRaw ?? []) as any[]) {
        actividadesPlan.set(a.id, {
          id: a.id,
          cantidad_objetivo: a.cantidad_objetivo != null ? Number(a.cantidad_objetivo) : null,
          duracion_plan_dias: a.duracion_plan_dias != null ? Number(a.duracion_plan_dias) : null,
          personal_planeado: a.personal_planeado != null ? Number(a.personal_planeado) : null,
        })
      }
    }

    const horasRealesPorTrabajador = new Map<string, number>()
    for (const a of (asistenciaHoy ?? []) as any[]) {
      const previas = horasRealesPorTrabajador.get(a.trabajador_id) ?? 0
      horasRealesPorTrabajador.set(a.trabajador_id, previas + Number(a.horas_regulares ?? 0) + Number(a.horas_extra ?? 0))
    }

    const entradasPorTrabajador = new Map<string, { actividadId: string; avanceCantidad: number | null }[]>()
    for (const a of (asistenciaActividad ?? []) as any[]) {
      if (!entradasPorTrabajador.has(a.trabajador_id)) entradasPorTrabajador.set(a.trabajador_id, [])
      entradasPorTrabajador.get(a.trabajador_id)!.push({
        actividadId: a.actividad_id,
        avanceCantidad: a.avance_cantidad != null ? Number(a.avance_cantidad) : null,
      })
    }

    // Todos los trabajadores con asistencia hoy, tengan o no avance por
    // actividad reportado (si no tienen entradas, sus horas reales igual
    // cuentan en el total del día, solo que su equivalente de plan es 0).
    const idsTrabajadores = new Set([...horasRealesPorTrabajador.keys(), ...entradasPorTrabajador.keys()])
    const trabajadoresHoy: TrabajadorDia[] = [...idsTrabajadores].map((trabajadorId) => ({
      trabajadorId,
      horasReales: horasRealesPorTrabajador.get(trabajadorId) ?? 0,
      entradas: entradasPorTrabajador.get(trabajadorId) ?? [],
    }))

    const totalesHoy = agregarRendimiento(trabajadoresHoy, actividadesPlan)
    horasRealesDia = totalesHoy.horasReales
    horasEquivalentesPlanDia = totalesHoy.horasEquivalentesPlan
  }

  // Acumulado histórico (desde el inicio del proyecto hasta AYER, no
  // incluye hoy todavía) -- se suma sobre las columnas horas_reales_dia
  // / horas_equivalentes_plan_dia ya guardadas día a día en
  // iidp_snapshots, para no tener que releer toda la asistencia
  // histórica en cada corrida del motor.
  const { data: acumPrevioRaw } = await supabase
    .from("iidp_snapshots")
    .select("horas_reales_dia, horas_equivalentes_plan_dia")
    .eq("proyecto_id", proyectoId)
    .lt("fecha", hoyISO(fecha))

  let horasRealesAcumulado = horasRealesDia
  let horasEquivalentesPlanAcumulado = horasEquivalentesPlanDia
  for (const s of (acumPrevioRaw ?? []) as any[]) {
    horasRealesAcumulado += Number(s.horas_reales_dia ?? 0)
    horasEquivalentesPlanAcumulado += Number(s.horas_equivalentes_plan_dia ?? 0)
  }

  // Retrabajo de los últimos 7 días
  const hace7dias = new Date(fecha.getTime() - 7 * 86400000)
  const { data: reportes7d } = await supabase
    .from("reportes_diarios")
    .select("id")
    .eq("proyecto_id", proyectoId)
    .gte("fecha", hoyISO(hace7dias))
    .lte("fecha", hoyISO(fecha))

  const reporteIds7d = ((reportes7d ?? []) as any[]).map((r: any) => r.id)
  let horasRetrabajo7d = 0
  let horasTrabajadas7d = 0

  if (reporteIds7d.length > 0) {
    const { data: avances7d } = await supabase
      .from("avance_diario")
      .select("retrabajo_horas, horas_trabajadas")
      .in("reporte_id", reporteIds7d)

    for (const av of (avances7d ?? []) as any[]) {
      horasRetrabajo7d += Number(av.retrabajo_horas ?? 0)
      horasTrabajadas7d += Number(av.horas_trabajadas ?? 0)
    }
  }

  // Materiales bajo stock mínimo (catálogo de la empresa)
  const { data: materiales } = await supabase
    .from("materiales_catalogo")
    .select("stock_actual, stock_minimo")
    .eq("empresa_id", empresaId)

  const materialesTotal = materiales?.length ?? 0
  const materialesBajoStock = ((materiales ?? []) as any[]).filter(
    (m: any) => m.stock_actual != null && m.stock_minimo != null && m.stock_actual <= m.stock_minimo
  ).length

  // Gestión: alertas con fecha límite ya vencida/hoy, cuántas tienen decisión
  const { data: alertasConLimite } = await supabase
    .from("alertas")
    .select("id, estado, fecha_limite_accion")
    .eq("proyecto_id", proyectoId)
    .not("fecha_limite_accion", "is", null)
    .lte("fecha_limite_accion", hoyISO(fecha))

  const alertasConFechaLimite = alertasConLimite?.length ?? 0
  const alertasAtendidasATiempo = ((alertasConLimite ?? []) as any[]).filter((al: any) =>
    ["en_revision", "resuelta"].includes(al.estado)
  ).length

  return {
    fecha,
    actividades,
    horasRealesDia,
    horasEquivalentesPlanDia,
    horasRealesAcumulado,
    horasEquivalentesPlanAcumulado,
    horasRetrabajo7d,
    horasTrabajadas7d,
    materialesBajoStock,
    materialesTotal,
    alertasAtendidasATiempo,
    alertasConFechaLimite,
  }
}
