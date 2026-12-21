import { createClient } from "@/lib/supabase/server"
import { redirect, notFound } from "next/navigation"
import type { ReactNode } from "react"
import { NuevoProyectoBoton } from "../nuevo-proyecto-boton"
import Link from "next/link"
import {
  Building2, DollarSign, TrendingUp, TrendingDown,
  Minus, CheckCircle, Clock, AlertTriangle, ChevronLeft,
  Users, Activity, GitMerge, QrCode, LogIn, LogOut, Sparkles
} from "lucide-react"
import { CircularProgress, Progress } from "@/components/ui/progress"
import { getDashboardData } from "@/lib/dashboard/queries"
import { cn } from "@/lib/utils"
import { EquipoProyecto, type TrabajadorEquipo } from "./equipo-proyecto"
import { AccesoProyecto, type UsuarioAcceso } from "./acceso-proyecto"
import { ClienteEmail } from "./cliente-email"
import { IdiomaCliente } from "./idioma-cliente"
import { TelefonoCliente } from "./telefono-cliente"
import { CoordenadasObra } from "./coordenadas-obra"
import { HoraEntrada } from "./hora-entrada"
import { ZonaHoraria } from "./zona-horaria"
import { MargenCO } from "./margen-co"
import { ArchivosProyecto, type ArchivoProyecto } from "./archivos-proyecto"
import { EstadoProyecto } from "./estado-proyecto"
import { SalvaProyecto } from "./salva-proyecto"
import { SubcontratistasProyecto, type SubcontratoFila } from "./subcontratistas-proyecto"
import { SeccionDesplegable } from "./seccion-desplegable"
import { PestanasProyecto } from "./pestanas-proyecto"
import { AlertasProyecto, type AlertaActiva, type AlertaHistorial } from "./alertas-proyecto"
import { InspeccionesProyecto, type PermisoDB } from "./inspecciones-proyecto"
import { calcularInspecciones, type InspeccionDB } from "@/lib/inspecciones/calculo"
import { scoreProductividad } from "@/lib/engine/iidp"
import { pesosDesdeConfig } from "@/lib/engine/types"
import { AvanceChart, type PuntoAvance } from "@/app/portal-cliente/avance-chart"

// ── Tipos ────────────────────────────────────────────────────

type SubcontratoProyecto = SubcontratoFila

type Proyecto = {
  id: string; codigo: string; nombre: string; cliente: string | null
  cliente_email: string | null
  idioma_cliente: string | null
  cliente_telefono: string | null
  coordenadas: { lat: number; lng: number } | null
  hora_entrada_esperada: string | null
  ubicacion: string | null; zona_horaria: string | null; estado: string
  fecha_inicio_plan: string; fecha_fin_plan: string
  fecha_inicio_real: string | null; fecha_fin_forecast: string | null
  presupuesto_base: number; presupuesto_venta: number; margen_objetivo: number
  margen_co_pct: number
}

type RegistroAsistenciaQR = {
  id: string
  tipo: "entrada" | "salida"
  hora: string
  nombre_manual: string | null
  cierre_automatico: boolean
  motivo_cierre: string | null
  llegada_tarde: boolean
  minutos_tarde: number | null
  horas_extra: number | null
  trabajador: { nombre_completo: string } | null
}

type Proceso = {
  id: string; codigo: string; nombre: string; orden: number
  actividades: Actividad[]
}

type Actividad = {
  id: string; codigo: string; nombre: string
  avance_porcentaje: number; estado: string
  costo_presupuesto: number; costo_real: number
  fecha_fin_plan: string | null; fecha_fin_forecast: string | null
  es_critica: boolean; disciplina: string | null
  duracion_plan_dias: number | null
}

type IIDPSnapshot = {
  id: string; fecha: string; score_total: number
  score_cronograma: number; score_finanzas: number
  score_productividad: number; score_calidad: number
  score_logistica: number; score_gestion: number
  tendencia: string | null
}

type Alerta = {
  id: string; titulo: string; nivel: string
  tipo: string; estado: string; created_at: string
}

type ChangeOrder = {
  id: string; numero: string | null; titulo: string
  estado: string; impacto_costo: number; impacto_dias: number
}

type CostoReal = { tipo_recurso: string; monto: number }

// ── Fetch ────────────────────────────────────────────────────

async function getData(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  // Verificar que el proyecto pertenece a la empresa del usuario
  const { data: proyecto } = await supabase
    .from("proyectos")
    .select(`
      id, codigo, nombre, cliente, cliente_email, idioma_cliente, cliente_telefono, coordenadas, hora_entrada_esperada, ubicacion, zona_horaria, estado,
      fecha_inicio_plan, fecha_fin_plan, fecha_inicio_real, fecha_fin_forecast,
      presupuesto_base, presupuesto_venta, margen_objetivo, margen_co_pct, configuracion
    `)
    .eq("id", id)
    .single()

  if (!proyecto) notFound()

  // "Hoy" en la fecha LOCAL de la obra (zona horaria del proyecto, no
  // siempre México), no en UTC del servidor -- de noche, UTC ya es el
  // día siguiente y esto hacía que "Registros de hoy" nunca encontrara
  // los check-ins recién hechos (y en proyectos fuera de México, la
  // zona equivocada corría el día -- o la hora mostrada -- varias horas).
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: proyecto.zona_horaria || "America/New_York" })

  // Queries paralelas (core — siempre disponibles)
  const [procesosRes, iidpRes, alertasRes, coRes, costosRes] = await Promise.all([
    supabase
      .from("procesos")
      .select(`
        id, codigo, nombre, orden,
        actividades (
          id, codigo, nombre, avance_porcentaje, estado,
          costo_presupuesto, costo_real, fecha_fin_plan, fecha_fin_forecast,
          es_critica, disciplina, duracion_plan_dias
        )
      `)
      .eq("proyecto_id", id)
      .order("orden"),

    supabase
      .from("iidp_snapshots")
      .select(`id, fecha, score_total, score_cronograma, score_finanzas,
        score_productividad, score_calidad, score_logistica, score_gestion, tendencia`)
      .eq("proyecto_id", id)
      .order("fecha", { ascending: false })
      .limit(6),

    supabase
      .from("alertas")
      .select("id, titulo, nivel, tipo, estado, created_at")
      .eq("proyecto_id", id)
      .eq("estado", "activa")
      .order("nivel"),

    supabase
      .from("change_orders")
      .select("id, numero, titulo, estado, impacto_costo, impacto_dias")
      .eq("proyecto_id", id)
      .order("created_at", { ascending: false }),

    supabase
      .from("costos_reales")
      .select("tipo_recurso, monto")
      .eq("proyecto_id", id),
  ])

  // Presupuesto por tipo de recurso (baseline actual) -- para poder
  // comparar cada tipo (Materiales, Mano de obra, etc.) contra lo
  // realmente gastado, no solo mostrar el gasto real aislado. También
  // sirve para listar tipos presupuestados que todavía no tienen
  // ningún costo real (ej. Subcontrato en $0 gastado) -- antes esos
  // tipos ni aparecían en el desglose.
  let presupuestoPorTipo: CostoReal[] = []
  try {
    const { data: presRow } = await supabase
      .from("presupuestos")
      .select("id")
      .eq("proyecto_id", id)
      .eq("es_baseline_actual", true)
      .limit(1)
      .maybeSingle()

    if (presRow?.id) {
      const { data: partidas } = await supabase
        .from("partidas_presupuesto")
        .select("tipo_recurso, monto_total")
        .eq("presupuesto_id", presRow.id)

      presupuestoPorTipo = ((partidas ?? []) as { tipo_recurso: string; monto_total: number }[])
        .map((p) => ({ tipo_recurso: p.tipo_recurso, monto: p.monto_total ?? 0 }))
    }
  } catch { /* sin presupuesto baseline todavía */ }

  // Queries opcionales — requieren migraciones 007/008; si no existen, no rompen la página
  let qrToken: string | null = null
  try {
    const qrRes = await supabase.from("proyectos").select("qr_token").eq("id", id).single()
    if (!qrRes.error) qrToken = (qrRes.data as any)?.qr_token ?? null
  } catch { /* migración no aplicada aún */ }

  const asistenciaHoyData: RegistroAsistenciaQR[] = []
  if (qrToken) {
    try {
      const res = await supabase
        .from("registros_asistencia_qr")
        .select("id, tipo, hora, nombre_manual, cierre_automatico, motivo_cierre, llegada_tarde, minutos_tarde, horas_extra, trabajador:trabajador_id(nombre_completo)")
        .eq("proyecto_id", id)
        .eq("fecha", hoy)
        .order("hora", { ascending: false })
        .limit(20)
      if (!res.error && res.data) asistenciaHoyData.push(...(res.data as unknown as RegistroAsistenciaQR[]))
    } catch { /* migración no aplicada aún */ }
  }

  // ── Perfil del usuario (para gestión de equipo) ─────────────
  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", user.id)
    .single()

  const ROLES_GESTION = ['capataz', 'project_manager', 'administrador', 'dueno', 'superadmin']
  const puedeGestionarEquipo = !!perfil && ROLES_GESTION.includes(perfil.rol)

  const ROLES_CLIENTE = ['project_manager', 'administrador', 'dueno', 'superadmin']
  const puedeEditarCliente = !!perfil && ROLES_CLIENTE.includes(perfil.rol)
  const esDueno = !!perfil && perfil.rol === 'dueno'

  // Salva del proyecto (migración 159) -- consulta aparte para no romper
  // la página si esa migración todavía no se corrió.
  const puedeSalvar = !!perfil && ['dueno', 'superadmin'].includes(perfil.rol)
  let salvaDescargadaAt: string | null = null
  if (puedeSalvar) {
    try {
      const { data: s } = await supabase
        .from("proyectos")
        .select("salva_descargada_at")
        .eq("id", id)
        .single()
      salvaDescargadaAt = (s as { salva_descargada_at?: string | null } | null)?.salva_descargada_at ?? null
    } catch { /* migración no aplicada aún */ }
  }

  const ROLES_GESTION_ACCESO = ['dueno', 'superadmin', 'administrador']
  const puedeGestionarAcceso = !!perfil && ROLES_GESTION_ACCESO.includes(perfil.rol)

  // ── Acceso de capataz/PM a este proyecto (requiere migración 053) ──
  let usuariosAsignados: UsuarioAcceso[] = []
  let usuariosDisponibles: UsuarioAcceso[] = []
  try {
    if (perfil?.empresa_id) {
      const [{ data: candidatos }, { data: asignacionesData }] = await Promise.all([
        supabase
          .from("perfiles_usuario")
          .select("id, nombre_completo, rol")
          .eq("empresa_id", perfil.empresa_id)
          .eq("activo", true)
          .in("rol", ["capataz", "project_manager"])
          .order("nombre_completo"),
        supabase
          .from("proyecto_usuarios_asignados")
          .select("usuario_id")
          .eq("proyecto_id", id),
      ])

      const asignadosIds = new Set((asignacionesData ?? []).map((a) => a.usuario_id as string))
      const todos = (candidatos ?? []) as UsuarioAcceso[]
      usuariosAsignados = todos.filter((u) => asignadosIds.has(u.id))
      usuariosDisponibles = todos.filter((u) => !asignadosIds.has(u.id))
    }
  } catch { /* migración 053 no aplicada aún */ }

  // ── Equipo autorizado (requiere migration 009) ────────────────
  let equipoAuth: TrabajadorEquipo[] = []
  let equipoDisponibles: TrabajadorEquipo[] = []

  // Nota: trabajadores tiene RLS restringida a roles de gestión (salario, datos
  // personales), así que aquí se usa trabajadores_directorio_empresa(), que solo
  // expone campos no sensibles a cualquier usuario autenticado (migración 035).
  const eqRes = await supabase
    .from("proyecto_trabajadores")
    .select("trabajador_id, rol_obra_proyecto")
    .eq("proyecto_id", id)
    .eq("autorizado", true)

  if (!eqRes.error && eqRes.data && perfil?.empresa_id) {
    const { data: directorioRaw } = await supabase.rpc("trabajadores_directorio_empresa")
    const directorio = new Map(
      ((directorioRaw ?? []) as (TrabajadorEquipo & { activo: boolean })[]).map((t) => [t.id, t])
    )

    const asignaciones = eqRes.data as { trabajador_id: string; rol_obra_proyecto: string | null }[]
    const rolPorProyecto = new Map(asignaciones.map((a) => [a.trabajador_id, a.rol_obra_proyecto]))
    const autorizadosIds = new Set(asignaciones.map(pt => pt.trabajador_id))

    equipoAuth = Array.from(autorizadosIds)
      .map((tid) => directorio.get(tid))
      .filter((t): t is TrabajadorEquipo & { activo: boolean } => t != null)
      .map((t) => ({
        id: t.id,
        nombre_completo: t.nombre_completo,
        rol_obra: t.rol_obra ?? null,
        especialidad: t.especialidad ?? null,
        rol_obra_proyecto: rolPorProyecto.get(t.id) ?? null,
      }))

    // Workers in the empresa not yet in this project
    equipoDisponibles = Array.from(directorio.values())
      .filter((t) => t.activo !== false && !autorizadosIds.has(t.id))
      .sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo))
      .map((t) => ({
        id: t.id,
        nombre_completo: t.nombre_completo,
        rol_obra: t.rol_obra ?? null,
        especialidad: t.especialidad ?? null,
      }))
  }

  // Historial de avance en el tiempo, para la gráfica (requiere migración
  // 110; si no existe todavía, simplemente no se muestra la gráfica).
  let historico: PuntoAvance[] = []
  try {
    const { data: historicoData } = await supabase.rpc("proyecto_avance_historico", { p_proyecto_id: id })
    historico = (historicoData ?? []) as PuntoAvance[]
  } catch { /* migración 110 no aplicada aún */ }

  // Archivos del proyecto (requiere migración 037; si no existe, no rompe la página)
  let archivos: ArchivoProyecto[] = []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let archivosRes: { data: any[] | null; error: unknown } = await supabase
      .from("proyecto_archivos")
      .select("id, categoria, nombre_archivo, storage_path, tamano_bytes, subido_por, created_at, proceso_id, perfiles_usuario ( nombre_completo )")
      .eq("proyecto_id", id)
      .order("created_at", { ascending: false })
    if (archivosRes.error) {
      // migración 166 (proceso_id) aún no aplicada: se carga sin división
      archivosRes = await supabase
        .from("proyecto_archivos")
        .select("id, categoria, nombre_archivo, storage_path, tamano_bytes, subido_por, created_at, perfiles_usuario ( nombre_completo )")
        .eq("proyecto_id", id)
        .order("created_at", { ascending: false })
    }
    if (!archivosRes.error && archivosRes.data) {
      archivos = (archivosRes.data as any[]).map((a) => ({
        id: a.id,
        categoria: a.categoria,
        nombre_archivo: a.nombre_archivo,
        storage_path: a.storage_path,
        tamano_bytes: a.tamano_bytes,
        subido_por: a.subido_por,
        subido_por_nombre: a.perfiles_usuario?.nombre_completo ?? null,
        created_at: a.created_at,
        proceso_id: a.proceso_id ?? null,
      }))
    }
  } catch { /* migración no aplicada aún */ }

  // Subcontratistas con contrato en este proyecto (RLS: solo roles de gestión los ven)
  let subcontratos: SubcontratoProyecto[] = []
  try {
    const { data: subs, error: errSubs } = await supabase
      .from("subcontratos")
      .select("id, alcance, monto_contrato, fecha_inicio, fecha_fin, estado, subcontratistas ( nombre_compania, especialidad, contacto_nombre, telefono )")
      .eq("proyecto_id", id)
      .order("created_at", { ascending: false })
    if (!errSubs && subs) {
      // Totales de facturas por contrato (si la migración 168 aún no corrió, quedan en 0)
      const tot: Record<string, { facturado: number; pagado: number; retenido: number; porAprobar: number; porPagar: number }> = {}
      try {
        const { data: facts } = await supabase
          .from("subcontrato_facturas")
          .select("subcontrato_id, estado, monto_bruto, monto_neto, retencion_monto, pagado_total")
          .eq("proyecto_id", id)
        for (const f of (facts ?? []) as any[]) {
          const t = (tot[f.subcontrato_id] ??= { facturado: 0, pagado: 0, retenido: 0, porAprobar: 0, porPagar: 0 })
          if (f.estado === "enviada") { t.porAprobar += 1; t.facturado += Number(f.monto_bruto ?? 0) }
          if (["aprobada", "pagada_parcial", "pagada"].includes(f.estado)) {
            t.facturado += Number(f.monto_bruto ?? 0)
            t.retenido += Number(f.retencion_monto ?? 0)
            t.pagado += Number(f.pagado_total ?? 0)
            t.porPagar += Math.max(0, Number(f.monto_neto ?? 0) - Number(f.pagado_total ?? 0))
          }
        }
      } catch { /* sin facturas */ }
      subcontratos = (subs as any[]).map((s) => ({
        ...(tot[s.id] ?? { facturado: 0, pagado: 0, retenido: 0, porAprobar: 0, porPagar: 0 }),
        id: s.id,
        alcance: s.alcance ?? "",
        monto_contrato: Number(s.monto_contrato ?? 0),
        fecha_inicio: s.fecha_inicio ?? null,
        fecha_fin: s.fecha_fin ?? null,
        estado: s.estado ?? "borrador",
        compania: s.subcontratistas?.nombre_compania ?? "—",
        especialidad: s.subcontratistas?.especialidad ?? null,
        contacto: s.subcontratistas?.contacto_nombre ?? null,
        telefono: s.subcontratistas?.telefono ?? null,
      }))
    }
  } catch { /* sin acceso o tabla no disponible */ }

  // Productividad "en vivo": el snapshot más reciente POR FECHA (iidp[0])
  // puede quedarse con un score_productividad viejo si lo último que se
  // editó fue un reporte de un día PASADO (vía historial) -- solo ese día
  // se recalcula, no el snapshot más reciente. Se recalcula sumando las
  // columnas crudas de TODOS los snapshots del proyecto (misma fórmula
  // que usa el motor), y se parcha sobre el snapshot más reciente antes
  // de devolverlo.
  const { data: totalesRendimientoRaw } = await supabase
    .from("iidp_snapshots")
    .select("horas_reales_dia, horas_equivalentes_plan_dia")
    .eq("proyecto_id", id)

  let sumaHorasReales = 0
  let sumaHorasEquivPlan = 0
  for (const s of (totalesRendimientoRaw ?? []) as { horas_reales_dia: number | null; horas_equivalentes_plan_dia: number | null }[]) {
    sumaHorasReales += Number(s.horas_reales_dia ?? 0)
    sumaHorasEquivPlan += Number(s.horas_equivalentes_plan_dia ?? 0)
  }
  const productividadActual = scoreProductividad(sumaHorasEquivPlan, sumaHorasReales)

  // Los pesos del IIDP viven en empresas.configuracion (no en
  // proyectos.configuracion, que solo guarda umbrales) -- mismo lugar de
  // donde los lee el motor (ver lib/engine/motor.ts).
  let pesosConfig: { iidp_pesos?: Record<string, number> } | null = null
  if (perfil?.empresa_id) {
    const { data: empresaRow } = await supabase
      .from("empresas")
      .select("configuracion")
      .eq("id", perfil.empresa_id)
      .single()
    pesosConfig = (empresaRow?.configuracion ?? null) as { iidp_pesos?: Record<string, number> } | null
  }
  const pesos = pesosDesdeConfig(pesosConfig as never)

  const iidpSnapshots = (iidpRes.data ?? []) as unknown as IIDPSnapshot[]
  if (iidpSnapshots.length > 0) {
    const s = iidpSnapshots[0]
    const scoreTotalActual =
      s.score_cronograma * pesos.cronograma +
      s.score_finanzas * pesos.finanzas +
      productividadActual * pesos.productividad +
      s.score_calidad * pesos.calidad +
      s.score_logistica * pesos.logistica +
      s.score_gestion * pesos.gestion
    iidpSnapshots[0] = { ...s, score_productividad: productividadActual, score_total: scoreTotalActual }
  }

  return {
    proyecto: proyecto as Proyecto,
    historico,
    archivos,
    usuarioId: user.id,
    procesos: (procesosRes.data ?? []) as unknown as Proceso[],
    iidp: iidpSnapshots,
    alertas: (alertasRes.data ?? []) as unknown as Alerta[],
    changeOrders: (coRes.data ?? []) as unknown as ChangeOrder[],
    costos: (costosRes.data ?? []) as unknown as CostoReal[],
    presupuestoPorTipo,
    qrToken,
    asistenciaHoy: asistenciaHoyData,
    esDueno,
    equipoAuth,
    equipoDisponibles,
    puedeGestionarEquipo,
    puedeEditarCliente,
    usuariosAsignados,
    usuariosDisponibles,
    puedeGestionarAcceso,
    puedeSalvar,
    salvaDescargadaAt,
    subcontratos,
  }
}

// ── Helpers ──────────────────────────────────────────────────

function formatMXN(n: number) {
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(0)}K`
  return `$${n.toLocaleString()}`
}

function formatDate(d: string | null) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString("es-MX", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
}

const estadoColor: Record<string, string> = {
  completada: "bg-emerald-100 text-emerald-700",
  en_progreso: "bg-blue-100 text-blue-700",
  no_iniciada: "bg-slate-100 text-slate-500",
  bloqueada: "bg-red-100 text-red-600",
  cancelada: "bg-slate-100 text-slate-400 line-through",
}

const nivelAlertaColor: Record<string, string> = {
  rojo: "bg-red-100 text-red-700 border-red-200",
  amarillo: "bg-amber-100 text-amber-700 border-amber-200",
  verde: "bg-emerald-100 text-emerald-700 border-emerald-200",
}

const dimensiones = [
  { key: "score_cronograma", label: "Cronograma" },
  { key: "score_finanzas", label: "Finanzas" },
  { key: "score_productividad", label: "Productividad" },
  { key: "score_calidad", label: "Calidad" },
  { key: "score_logistica", label: "Logística" },
  { key: "score_gestion", label: "Gestión" },
] as const

function scoreColor(s: number) {
  if (s >= 80) return "text-emerald-600"
  if (s >= 60) return "text-amber-600"
  return "text-red-600"
}
function scoreBar(s: number) {
  if (s >= 80) return "bg-emerald-500"
  if (s >= 60) return "bg-amber-500"
  return "bg-red-500"
}

function TendIcon({ t }: { t: string | null }) {
  if (t === "mejorando") return <TrendingUp className="h-4 w-4 text-emerald-600" />
  if (t === "empeorando" || t === "deteriorando") return <TrendingDown className="h-4 w-4 text-red-600" />
  return <Minus className="h-4 w-4 text-slate-400" />
}

// ── Page ─────────────────────────────────────────────────────

// Alertas activas (con todo el detalle para decidir) + historial de las ya
// cerradas (resueltas, archivadas o descartadas). Si la migración 170 aún no
// corrió, el historial se arma sin las columnas nuevas.
async function getAlertasProyecto(id: string): Promise<{
  activas: AlertaActiva[]
  historial: AlertaHistorial[]
  puedeArchivar: boolean
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  let rol: string | null = null
  if (user) {
    const { data: perfil } = await supabase.from("perfiles_usuario").select("rol").eq("id", user.id).single()
    rol = perfil?.rol ?? null
  }

  const { data: act } = await supabase
    .from("alertas")
    .select(`
      id, tipo, nivel, estado, titulo, que_ocurrio, causa_probable,
      desviacion_actual, proyeccion_sin_accion, impacto_financiero,
      fecha_limite_accion, rol_que_decide, alternativas,
      actividades ( nombre, codigo )
    `)
    .eq("proyecto_id", id)
    .in("estado", ["activa", "en_revision"])
    .order("created_at", { ascending: false })

  const orden: Record<string, number> = { rojo: 0, amarillo: 1, verde: 2 }
  const activas = ((act ?? []) as unknown as AlertaActiva[]).sort(
    (a, b) => (orden[a.nivel] ?? 9) - (orden[b.nivel] ?? 9)
  )

  let historial: AlertaHistorial[] = []
  const completo = await supabase
    .from("alertas")
    .select(`
      id, tipo, nivel, estado, titulo, que_ocurrio, impacto_financiero, created_at,
      cerrada_at, resultado, nota_cierre, archivada,
      actividades ( nombre, codigo )
    `)
    .eq("proyecto_id", id)
    .in("estado", ["resuelta", "descartada"])
    .order("created_at", { ascending: false })
  if (!completo.error) {
    historial = (completo.data ?? []) as unknown as AlertaHistorial[]
  } else {
    const basico = await supabase
      .from("alertas")
      .select("id, tipo, nivel, estado, titulo, que_ocurrio, impacto_financiero, created_at, updated_at, actividades ( nombre, codigo )")
      .eq("proyecto_id", id)
      .in("estado", ["resuelta", "descartada"])
      .order("created_at", { ascending: false })
    historial = ((basico.data ?? []) as any[]).map((a) => ({
      ...a,
      cerrada_at: a.updated_at ?? null,
      resultado: a.estado === "resuelta" ? "resuelta_sola" : "no_aplica",
      nota_cierre: null,
      archivada: false,
    })) as AlertaHistorial[]
  }

  return {
    activas,
    historial,
    puedeArchivar: !!rol && ["dueno", "superadmin", "administrador", "project_manager"].includes(rol),
  }
}

// Permiso e inspecciones del proyecto. Si la migración 171 aún no corrió,
// las consultas fallan y la pestaña muestra el formulario vacío.
async function getInspeccionesProyecto(id: string): Promise<{ permiso: PermisoDB | null; inspecciones: InspeccionDB[] }> {
  const supabase = await createClient()
  const { data: permisos, error } = await supabase
    .from("proyecto_permisos")
    .select("id, jurisdiccion, numero_permiso, numero_proceso, folio, direccion, fecha_emision, url_solicitud, telefono_inspecciones, telefono_bomberos, retenciones")
    .eq("proyecto_id", id)
    .order("created_at", { ascending: true })
    .limit(1)
  if (error || !permisos || permisos.length === 0) return { permiso: null, inspecciones: [] }
  const permiso = permisos[0] as unknown as PermisoDB
  const { data: insp } = await supabase
    .from("proyecto_inspecciones")
    .select("id, permiso_id, etapa, etapa_orden, area, codigo, nombre, orden, actividades_ids, umbral_pct, depende_de, estado, fecha_solicitud, fecha_inspeccion, nota")
    .eq("permiso_id", permiso.id)
    .order("etapa_orden")
    .order("orden")
  return { permiso, inspecciones: (insp ?? []) as unknown as InspeccionDB[] }
}

// Ficha completa de un proyecto. La usan /proyectos/[id] y el Dashboard
// (que la muestra para el proyecto activo, con el selector arriba a la
// derecha). `selector` y `mostrarNuevo` solo los pasa el Dashboard.
export async function FichaProyecto({
  id,
  selector,
  mostrarNuevo = false,
}: {
  id: string
  selector?: ReactNode
  mostrarNuevo?: boolean
}) {
  // Finanzas (costos, presupuesto, margen, subcontratos) solo para dueño,
  // administrador y project manager. get_rol_usuario respeta "Ver como".
  const supabaseRol = await createClient()
  const { data: rolEf } = await supabaseRol.rpc("get_rol_usuario")
  const verFinanzas = ["dueno", "superadmin", "administrador", "project_manager"].includes((rolEf as string) ?? "")
  const { proyecto, historico, archivos, usuarioId, procesos, iidp, alertas, changeOrders, costos, presupuestoPorTipo, qrToken, asistenciaHoy, esDueno, equipoAuth, equipoDisponibles, puedeGestionarEquipo, puedeEditarCliente, usuariosAsignados, usuariosDisponibles, puedeGestionarAcceso, puedeSalvar, salvaDescargadaAt, subcontratos } = await getData(id)

  // Avance plan vs real por proceso (misma fuente que usaba el dashboard)
  const { avancePorProceso } = await getDashboardData(id)
  const alertasProy = await getAlertasProyecto(id)
  const inspProy = await getInspeccionesProyecto(id)
  const actividadesAvance = procesos.flatMap((pr) =>
    pr.actividades.map((a) => ({ id: a.id, codigo: a.codigo, nombre: a.nombre, proceso: pr.nombre, avance: a.avance_porcentaje ?? 0 }))
  )
  const inspPorPedir = calcularInspecciones(inspProy.inspecciones, actividadesAvance).filter((i) => i.porPedir)

  const ultimoIIDP = iidp[0] ?? null

  // Cálculos de presupuesto
  const costoTotal = costos.reduce((s, c) => s + (c.monto ?? 0), 0)
  const desviacionCosto = costoTotal - proyecto.presupuesto_base
  const desviacionPct = proyecto.presupuesto_base > 0
    ? ((costoTotal - proyecto.presupuesto_base) / proyecto.presupuesto_base) * 100 : 0

  // Avance global: mezcla en partes iguales costo_presupuesto (material +
  // mano de obra) y duracion_plan_dias -- misma convención que
  // lib/dashboard/queries.ts, proyectos-client.tsx y
  // cliente_ver_avance_general() (migración 093), para que esta ficha,
  // el Dashboard, la lista de Proyectos y el portal del cliente
  // muestren siempre el mismo número. Actividades sin costo o sin
  // duración cuentan con peso 1 en ese criterio.
  const todasActividades = procesos.flatMap((p) => p.actividades)
  const pesoCostoGlobal = todasActividades.reduce((s, a) => s + (a.costo_presupuesto > 0 ? a.costo_presupuesto : 1), 0)
  const pesoDuracionGlobal = todasActividades.reduce((s, a) => s + ((a.duracion_plan_dias ?? 0) > 0 ? (a.duracion_plan_dias as number) : 1), 0)
  const avanceGlobalCosto = pesoCostoGlobal > 0
    ? todasActividades.reduce((s, a) => s + (a.avance_porcentaje ?? 0) * (a.costo_presupuesto > 0 ? a.costo_presupuesto : 1), 0) / pesoCostoGlobal
    : 0
  const avanceGlobalDuracion = pesoDuracionGlobal > 0
    ? todasActividades.reduce((s, a) => s + (a.avance_porcentaje ?? 0) * ((a.duracion_plan_dias ?? 0) > 0 ? (a.duracion_plan_dias as number) : 1), 0) / pesoDuracionGlobal
    : 0
  const avanceGlobal = (avanceGlobalCosto + avanceGlobalDuracion) / 2

  const actividadesCriticas = todasActividades.filter((a) => a.es_critica && a.estado !== "completada")

  // Change orders aprobados
  const coAprobados = changeOrders.filter((co) => ["aprobado", "facturado", "cobrado"].includes(co.estado))
  const coImpacto = coAprobados.reduce((s, co) => s + (co.impacto_costo ?? 0), 0)

  // Costos reales por tipo, y su contraparte presupuestada -- se unen
  // las claves de ambos (no solo las de costos reales) para que un tipo
  // presupuestado sin gasto real todavía (ej. Subcontrato) también
  // aparezca en el desglose, en vez de desaparecer silenciosamente.
  const costosPorTipo = costos.reduce((acc: Record<string, number>, c) => {
    acc[c.tipo_recurso] = (acc[c.tipo_recurso] ?? 0) + c.monto
    return acc
  }, {})
  const presupuestoPorTipoMap = presupuestoPorTipo.reduce((acc: Record<string, number>, c) => {
    acc[c.tipo_recurso] = (acc[c.tipo_recurso] ?? 0) + c.monto
    return acc
  }, {})
  const tiposDesglose = Array.from(new Set([...Object.keys(costosPorTipo), ...Object.keys(presupuestoPorTipoMap)]))

  const tipoLabel: Record<string, string> = {
    mano_obra: "Mano de obra", material: "Materiales",
    equipo: "Equipo", subcontrato: "Subcontrato", indirecto: "Indirecto"
  }

  return (
    <div>
      {/* Header con breadcrumb */}
      <div className="border-b border-slate-200 bg-white px-6 py-4">
        {selector ? (
          <div className="flex items-center justify-end gap-2 mb-3 flex-wrap">
            {mostrarNuevo && (
              <>
                <Link
                  href="/proyectos/importar"
                  className="inline-flex items-center gap-1.5 text-sm font-medium border border-slate-200 text-slate-700 px-3 py-1.5 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <Sparkles className="h-4 w-4" />
                  Importar
                </Link>
                <NuevoProyectoBoton />
              </>
            )}
            {selector}
          </div>
        ) : (
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-700 transition-colors mb-3"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Volver al dashboard
          </Link>
        )}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="font-mono text-xs text-slate-400">{proyecto.codigo}</span>
              <EstadoProyecto proyectoId={proyecto.id} estadoInicial={proyecto.estado} puedeEditar={puedeEditarCliente} />
            </div>
            <h1 className="text-xl font-bold text-slate-900">{proyecto.nombre}</h1>
            {proyecto.cliente && <p className="text-sm text-slate-500 mt-0.5">{proyecto.cliente}</p>}
            <details className="mt-2 group">
              <summary className="cursor-pointer select-none text-xs text-blue-600 hover:underline list-none">
                Datos del proyecto (cliente, ubicación, horario)
              </summary>
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm bg-slate-50 border border-slate-100 rounded-lg p-3">
                {[
                  { label: "Inicio plan", val: formatDate(proyecto.fecha_inicio_plan) },
                  { label: "Fin plan", val: formatDate(proyecto.fecha_fin_plan) },
                  { label: "Inicio real", val: formatDate(proyecto.fecha_inicio_real) },
                  { label: "Fin forecast", val: formatDate(proyecto.fecha_fin_forecast) },
                ].map((item) => (
                  <div key={item.label}>
                    <p className="text-xs text-slate-400">{item.label}</p>
                    <p className="font-medium text-slate-700">{item.val}</p>
                  </div>
                ))}
                {proyecto.ubicacion && (
                  <p className="col-span-2 sm:col-span-4 text-xs text-slate-500">📍 {proyecto.ubicacion}</p>
                )}
              </div>
            <div className="mt-2 space-y-1">
              <ClienteEmail proyectoId={proyecto.id} emailInicial={proyecto.cliente_email} puedeEditar={puedeEditarCliente} />
              <IdiomaCliente proyectoId={proyecto.id} idiomaInicial={proyecto.idioma_cliente === "en" ? "en" : "es"} puedeEditar={puedeEditarCliente} />
              <TelefonoCliente proyectoId={proyecto.id} telefonoInicial={proyecto.cliente_telefono} puedeEditar={puedeEditarCliente} />
              <CoordenadasObra proyectoId={proyecto.id} coordenadasIniciales={proyecto.coordenadas} puedeEditar={puedeEditarCliente} />
              <HoraEntrada proyectoId={proyecto.id} horaInicial={proyecto.hora_entrada_esperada} puedeEditar={puedeEditarCliente} />
              <ZonaHoraria proyectoId={proyecto.id} zonaInicial={proyecto.zona_horaria} puedeEditar={puedeEditarCliente} />
              {verFinanzas && <MargenCO proyectoId={proyecto.id} margenInicial={proyecto.margen_co_pct} puedeEditar={puedeEditarCliente} />}
            </div>
            </details>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6 max-w-5xl">
        {inspPorPedir.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900">
              <p className="font-semibold">
                {inspPorPedir.length === 1 ? "Toca pedir 1 inspección" : `Toca pedir ${inspPorPedir.length} inspecciones`}
              </p>
              <p className="text-xs mt-0.5">
                {inspPorPedir.slice(0, 4).map((i) => `${i.codigo} ${i.nombre}`).join(" · ")}
                {inspPorPedir.length > 4 ? ` · y ${inspPorPedir.length - 4} más` : ""}
              </p>
              <p className="text-xs mt-1 text-amber-700">Abre la pestaña <b>Inspecciones</b> para ver el enlace y los datos de solicitud.</p>
            </div>
          </div>
        )}
        <PestanasProyecto
          key={id}
          pestanas={[
            {
              id: "resumen",
              label: "Resumen",
              content: (
                <>
                {/* ── Métricas rápidas ── */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    {
                      label: "Avance global",
                      val: `${Math.round(avanceGlobal)}%`,
                      color: avanceGlobal >= 80 ? "text-emerald-600" : avanceGlobal >= 50 ? "text-blue-600" : "text-slate-700",
                    },
                    {
                      label: "Costo real vs base",
                      val: `${desviacionCosto >= 0 ? "+" : ""}${formatMXN(desviacionCosto)}`,
                      color: desviacionCosto > 0 ? "text-red-600" : "text-emerald-600",
                    },
                    {
                      label: "Alertas activas",
                      val: alertas.length,
                      color: alertas.some((a) => a.nivel === "rojo") ? "text-red-600"
                        : alertas.length > 0 ? "text-amber-600" : "text-emerald-600",
                    },
                    {
                      label: proyecto.fecha_fin_plan ? `Fin forecast · plan ${formatDate(proyecto.fecha_fin_plan)}` : "Fin forecast",
                      val: formatDate(proyecto.fecha_fin_forecast),
                      color: "text-slate-700",
                    },
                  ].filter((s) => verFinanzas || s.label !== "Costo real vs base").map((s) => (
                    <div key={s.label} className="bg-white border border-slate-200 rounded-xl p-4 text-center">
                      <p className={cn("font-bold", s.color, typeof s.val === "string" && s.val.length > 8 ? "text-lg leading-8" : "text-2xl")}>{s.val}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{s.label}</p>
                    </div>
                  ))}
                </div>

                {/* ── Avance en el tiempo ── */}
                <AvanceChart datos={historico} en={false} label="Avance en el tiempo" />

                {/* ── Avance por proceso: plan vs real ── */}
                {avancePorProceso.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="flex items-baseline gap-2 mb-4">
                      <h2 className="text-sm font-semibold text-slate-700">Avance por proceso</h2>
                      <span className="text-xs text-slate-400">· plan vs. real al día de hoy</span>
                    </div>
                    <div className="space-y-4">
                      {avancePorProceso.map((p) => (
                        <div key={p.id}>
                          <div className="flex justify-between items-center mb-1.5">
                            <span className="text-sm font-medium text-slate-700">{p.nombre}</span>
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-slate-400">Plan {p.plan_pct}%</span>
                              <span className={cn("font-semibold", p.real_pct < p.plan_pct ? "text-red-600" : "text-emerald-600")}>
                                Real {p.real_pct}%
                              </span>
                            </div>
                          </div>
                          <div className="relative">
                            <Progress value={p.plan_pct} colorClass="bg-slate-200" size="md" />
                            <div className="absolute inset-0">
                              <Progress
                                value={p.real_pct}
                                colorClass={p.real_pct < p.plan_pct ? "bg-red-500" : "bg-emerald-500"}
                                size="md"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── IIDP ── */}
                {ultimoIIDP && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <Activity className="h-4 w-4 text-slate-400" />
                      <h2 className="text-sm font-semibold text-slate-700">Desempeño IIDP</h2>
                      <span className="text-xs text-slate-400">· {formatDate(ultimoIIDP.fecha)}</span>
                      <span className="ml-auto flex items-center gap-1 text-xs text-slate-500">
                        <TendIcon t={ultimoIIDP.tendencia} />
                        {ultimoIIDP.tendencia ?? "estable"}
                      </span>
                    </div>
                    <div className="flex items-center gap-6">
                      <CircularProgress value={Math.round(ultimoIIDP.score_total)} size={72} strokeWidth={6} />
                      <div className="flex-1 space-y-1.5">
                        {dimensiones.map(({ key, label }) => {
                          const val = Math.round((ultimoIIDP as unknown as Record<string, number>)[key] ?? 0)
                          return (
                            <div key={key} className="flex items-center gap-2">
                              <span className="text-xs text-slate-500 w-24 shrink-0">{label}</span>
                              <div className="flex-1 bg-slate-100 rounded-full h-1.5">
                                <div className={cn("h-1.5 rounded-full", scoreBar(val))} style={{ width: `${val}%` }} />
                              </div>
                              <span className={cn("text-xs font-bold w-8 text-right", scoreColor(val))}>{val}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}

                </>
              ),
            },
            {
              id: "alertas",
              label: "Alertas",
              badge: alertasProy.activas.length,
              content: (
                <AlertasProyecto
                  activas={alertasProy.activas}
                  historial={alertasProy.historial}
                  puedeArchivar={alertasProy.puedeArchivar}
                />
              ),
            },
            {
              id: "inspecciones",
              label: "Inspecciones",
              badge: inspPorPedir.length,
              content: (
                <InspeccionesProyecto
                  proyectoId={proyecto.id}
                  permiso={inspProy.permiso}
                  inspecciones={inspProy.inspecciones}
                  actividades={actividadesAvance}
                  puedeGestionar={alertasProy.puedeArchivar}
                  direccionProyecto={proyecto.ubicacion ?? ""}
                />
              ),
            },
            {
              id: "cronograma",
              label: "Cronograma",
              content: (
                <>
                {/* ── Procesos y actividades ── */}
                <SeccionDesplegable
                  icono={<CheckCircle className="h-4 w-4 text-slate-400 shrink-0" />}
                  titulo="Procesos y actividades"
                  defaultAbierta
                  contador={`${todasActividades.length} actividades`}
                  extra={
                    <a
                      href={`/gantt/${id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-600 hover:underline shrink-0"
                    >
                      Ver / imprimir diagrama de Gantt ↗
                    </a>
                  }
                >
                  <div className="space-y-4">
                    {procesos.map((proc) => {
                      const avanceProceso = proc.actividades.length > 0
                        ? proc.actividades.reduce((s, a) => s + (a.avance_porcentaje ?? 0), 0) / proc.actividades.length
                        : 0
                      return (
                        <div key={proc.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                          {/* Header del proceso */}
                          <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-slate-400">{proc.codigo}</span>
                              <h3 className="text-sm font-semibold text-slate-700">{proc.nombre}</h3>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-24 bg-slate-200 rounded-full h-1.5">
                                <div
                                  className={cn("h-1.5 rounded-full", scoreBar(avanceProceso))}
                                  style={{ width: `${avanceProceso}%` }}
                                />
                              </div>
                              <span className={cn("text-xs font-bold", scoreColor(avanceProceso))}>
                                {Math.round(avanceProceso)}%
                              </span>
                            </div>
                          </div>

                          {/* Actividades */}
                          <div className="divide-y divide-slate-50">
                            {proc.actividades.map((act) => (
                              <div key={act.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors">
                                {act.es_critica && (
                                  <div className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" title="Ruta crítica" />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-xs text-slate-400 shrink-0">{act.codigo}</span>
                                    <span className="text-sm text-slate-700 truncate">{act.nombre}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <div className="w-20 bg-slate-100 rounded-full h-1.5 hidden sm:block">
                                    <div
                                      className={cn("h-1.5 rounded-full", scoreBar(act.avance_porcentaje ?? 0))}
                                      style={{ width: `${act.avance_porcentaje ?? 0}%` }}
                                    />
                                  </div>
                                  <span className="text-xs font-bold text-slate-600 w-8 text-right">
                                    {Math.round(act.avance_porcentaje ?? 0)}%
                                  </span>
                                  <span className={cn("text-xs px-1.5 py-0.5 rounded font-medium", estadoColor[act.estado] ?? "bg-slate-100 text-slate-500")}>
                                    {act.estado.replace(/_/g, " ")}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </SeccionDesplegable>

                </>
              ),
            },
            {
              id: "finanzas",
              label: "Finanzas",
              content: (
                <>
                {/* ── Presupuesto ── */}
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <DollarSign className="h-4 w-4 text-slate-400" />
                    <h2 className="text-sm font-semibold text-slate-700">Presupuesto y costos</h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                    {[
                      { label: "Presupuesto base", val: formatMXN(proyecto.presupuesto_base), color: "text-slate-700" },
                      { label: "Presupuesto venta", val: formatMXN(proyecto.presupuesto_venta), color: "text-slate-700" },
                      { label: "Costo real acum.", val: formatMXN(costoTotal), color: desviacionCosto > 0 ? "text-red-600" : "text-emerald-600" },
                      {
                        label: "Desviación",
                        val: `${desviacionCosto >= 0 ? "+" : ""}${desviacionPct.toFixed(1)}%`,
                        color: desviacionPct > 10 ? "text-red-600" : desviacionPct > 5 ? "text-amber-600" : "text-emerald-600"
                      },
                    ].map((s) => (
                      <div key={s.label}>
                        <p className="text-xs text-slate-400 mb-0.5">{s.label}</p>
                        <p className={cn("text-lg font-bold", s.color)}>{s.val}</p>
                      </div>
                    ))}
                  </div>

                  {/* Desglose por tipo -- real vs. presupuestado, no solo el real
                      aislado, y se listan también los tipos que tienen
                      presupuesto pero todavía $0 de gasto real. */}
                  {tiposDesglose.length > 0 && (
                    <div className="pt-3 border-t border-slate-100">
                      <p className="text-xs text-slate-400 mb-2">Desglose por tipo de recurso (real / presupuestado)</p>
                      <div className="space-y-1.5">
                        {tiposDesglose
                          .map((tipo) => ({
                            tipo,
                            real: costosPorTipo[tipo] ?? 0,
                            presupuesto: presupuestoPorTipoMap[tipo] ?? 0,
                          }))
                          .sort((a, b) => b.real - a.real)
                          .map(({ tipo, real, presupuesto }) => {
                            const pct = presupuesto > 0 ? Math.min((real / presupuesto) * 100, 100) : real > 0 ? 100 : 0
                            const excede = presupuesto > 0 && real > presupuesto
                            return (
                              <div key={tipo} className="flex items-center gap-2">
                                <span className="text-xs text-slate-500 w-28 shrink-0">{tipoLabel[tipo] ?? tipo}</span>
                                <div className="flex-1 bg-slate-100 rounded-full h-1.5">
                                  <div className={cn("h-1.5 rounded-full", excede ? "bg-red-500" : "bg-slate-500")} style={{ width: `${pct}%` }} />
                                </div>
                                <span className={cn("text-xs font-medium w-28 text-right", excede ? "text-red-600 font-semibold" : "text-slate-600")}>
                                  {formatMXN(real)} / {presupuesto > 0 ? formatMXN(presupuesto) : "sin presup."}
                                </span>
                              </div>
                            )
                          })}
                      </div>
                    </div>
                  )}

                  {coImpacto > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-slate-500">+ Impacto de change orders aprobados</span>
                      <span className="font-semibold text-red-600">+{formatMXN(coImpacto)}</span>
                    </div>
                  )}
                </div>

                {/* ── Change Orders ── */}
                {changeOrders.length > 0 && (
                  <section>
                    <div className="flex items-center gap-2 mb-3">
                      <GitMerge className="h-4 w-4 text-slate-400" />
                      <h2 className="text-sm font-semibold text-slate-700">Change Orders</h2>
                      <span className="text-xs text-slate-400">· {changeOrders.length}</span>
                      <Link href="/change-orders" className="ml-auto text-xs text-blue-600 hover:underline">Gestionar change orders</Link>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-50">
                      {changeOrders.map((co) => (
                        <div key={co.id} className="flex items-center gap-3 px-4 py-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              {co.numero && (
                                <span className="font-mono text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">{co.numero}</span>
                              )}
                              <span className="text-xs text-slate-500 capitalize">{co.estado.replace(/_/g, " ")}</span>
                            </div>
                            <p className="text-sm font-medium text-slate-800">{co.titulo}</p>
                          </div>
                          <div className="text-right shrink-0">
                            {co.impacto_costo !== 0 && (
                              <p className={cn("text-sm font-bold", co.impacto_costo > 0 ? "text-red-600" : "text-emerald-600")}>
                                {co.impacto_costo > 0 ? "+" : ""}{formatMXN(co.impacto_costo)}
                              </p>
                            )}
                            {co.impacto_dias !== 0 && (
                              <p className="text-xs text-amber-600">+{co.impacto_dias}d</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                </>
              ),
            },
            {
              id: "subcontratistas",
              label: "Subcontratistas",
              badge: subcontratos.reduce((n, c) => n + c.porAprobar, 0),
              content: (
                <>
                {/* ── Subcontratistas del proyecto ── */}
                {(subcontratos.length > 0 || esDueno) && (
                  <section>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                        <Users className="h-4 w-4 text-slate-400" /> Subcontratistas
                        <span className="text-xs font-normal text-slate-400">· {subcontratos.length} contrato{subcontratos.length === 1 ? "" : "s"}</span>
                      </h2>
                      <Link href="/subcontratistas" className="text-xs text-blue-600 hover:underline">Gestionar contratos</Link>
                    </div>
                    {subcontratos.length === 0 ? (
                      <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">
                        Ningún subcontratista tiene contrato en este proyecto todavía. Créalo en Subcontratistas → Contratos → Nuevo contrato.
                      </p>
                    ) : (
                      <SubcontratistasProyecto subcontratos={subcontratos} />
                    )}
                  </section>
                )}

                </>
              ),
            },
            {
              id: "equipo",
              label: "Equipo",
              content: (
                <>
                {/* ── Equipo en obra ── */}
                <EquipoProyecto
                  proyectoId={proyecto.id}
                  equipo={equipoAuth}
                  disponibles={equipoDisponibles}
                  puedeGestionar={puedeGestionarEquipo}
                />

                {/* ── Acceso de capataz/PM a este proyecto ── */}
                <AccesoProyecto
                  proyectoId={proyecto.id}
                  asignados={usuariosAsignados}
                  disponibles={usuariosDisponibles}
                  puedeGestionar={puedeGestionarAcceso}
                />

                {/* ── QR Asistencia ── */}
                {qrToken && (
                  <section>
                    <div className="flex items-center gap-2 mb-3">
                      <QrCode className="h-4 w-4 text-slate-400" />
                      <h2 className="text-sm font-semibold text-slate-700">Control de asistencia QR</h2>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="flex flex-col sm:flex-row gap-6 items-start">
                        {/* QR Code */}
                        <div className="shrink-0 flex flex-col items-center gap-2">
                          <div className="bg-white border-2 border-slate-200 rounded-xl p-3 shadow-sm">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(
                                `${process.env.NEXT_PUBLIC_APP_URL || "https://vertikall-haus.vercel.app"}/check-in/${qrToken}`
                              )}&size=160x160&bgcolor=ffffff&color=0f172a&margin=4`}
                              alt="QR de asistencia"
                              width={160}
                              height={160}
                              className="rounded"
                            />
                          </div>
                          <p className="text-xs text-slate-400 text-center max-w-[160px]">
                            Los trabajadores escanean este código al llegar y salir
                          </p>
                          <a
                            href={`/check-in/${qrToken}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:underline"
                          >
                            Abrir página de check-in ↗
                          </a>
                          <a
                            href={`/imprimir-qr/${id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:underline"
                          >
                            Imprimir QR ↗
                          </a>
                        </div>

                        {/* Asistencia de hoy */}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                            Registros de hoy ({asistenciaHoy.length})
                          </p>
                          {asistenciaHoy.length === 0 ? (
                            <div className="text-center py-8 text-slate-400">
                              <QrCode className="h-8 w-8 mx-auto mb-2 opacity-30" />
                              <p className="text-sm">Sin registros por hoy</p>
                              <p className="text-xs mt-0.5">Los trabajadores verán este panel al escanear</p>
                            </div>
                          ) : (
                            <div className="space-y-1.5 max-h-64 overflow-y-auto">
                              {asistenciaHoy.map((r) => {
                                const nombre = (r.trabajador as any)?.nombre_completo ?? r.nombre_manual ?? "Sin nombre"
                                return (
                                  <div key={r.id} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-slate-50">
                                    <span className={cn(
                                      "h-6 w-6 rounded-full flex items-center justify-center shrink-0",
                                      r.tipo === "entrada" ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"
                                    )}>
                                      {r.tipo === "entrada"
                                        ? <LogIn className="h-3 w-3" />
                                        : <LogOut className="h-3 w-3" />
                                      }
                                    </span>
                                    <span className="flex-1 text-sm font-medium text-slate-700 truncate">
                                      {nombre}
                                      {r.motivo_cierre === "8_horas" && (
                                        <span className="ml-1.5 text-[10px] font-normal text-amber-600">(cierre automático, 8h)</span>
                                      )}
                                      {r.motivo_cierre === "cambio_proyecto" && (
                                        <span className="ml-1.5 text-[10px] font-normal text-amber-600">(cerrado por cambio de proyecto)</span>
                                      )}
                                      {r.llegada_tarde && (
                                        <span className="ml-1.5 text-[10px] font-normal text-red-500">(llegada tarde, +{r.minutos_tarde}min)</span>
                                      )}
                                      {!!r.horas_extra && r.horas_extra > 0 && (
                                        <span className="ml-1.5 text-[10px] font-normal text-blue-600">(+{r.horas_extra}h extra)</span>
                                      )}
                                    </span>
                                    <span className="text-xs text-slate-400 font-mono shrink-0">
                                      {r.hora?.substring(0, 5) ?? "—"}
                                    </span>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>
                )}
                </>
              ),
            },
            {
              id: "archivos",
              label: "Archivos",
              content: (
                <>
                {/* ── Archivos del proyecto ── */}
                <ArchivosProyecto
                  proyectoId={proyecto.id}
                  archivosIniciales={archivos}
                  divisiones={procesos.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre }))}
                  usuarioId={usuarioId}
                  esDueno={esDueno}
                />

                {/* ── Salva y cierre (solo dueño) ── */}
                {puedeSalvar && (
                  <SalvaProyecto
                    proyectoId={proyecto.id}
                    proyectoNombre={proyecto.nombre}
                    proyectoCodigo={proyecto.codigo}
                    estado={proyecto.estado}
                    salvaDescargadaAt={salvaDescargadaAt}
                  />
                )}

                </>
              ),
            },
          ].filter((p) => verFinanzas || !["finanzas", "subcontratistas"].includes(p.id))}
        />

      </div>
    </div>
  )
}
