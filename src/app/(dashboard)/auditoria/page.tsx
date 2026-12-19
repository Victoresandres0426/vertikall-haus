import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { Header } from "@/components/layout/header"
import { FinanzasTabs } from "@/components/layout/finanzas-tabs"
import { SelectorProyectoActivo } from "@/components/layout/selector-proyecto-activo"
import { getProyectoActivoId, resolverProyectoActivo } from "@/lib/proyecto-activo"
import {
  calcularAuditoria,
  type ActividadAud,
  type AsignacionAud,
  type COAud,
  type FacturaAud,
} from "@/lib/auditoria/calculo"
import { AuditoriaClient } from "./auditoria-client"

const ROLES_AUDITORIA = ["administrador", "dueno", "superadmin"]

export default async function AuditoriaPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: perfil } = await supabase.from("perfiles_usuario").select("rol").eq("id", user.id).single()
  if (!perfil || !ROLES_AUDITORIA.includes(perfil.rol)) redirect("/sin-acceso")

  const { data: proyectos } = await supabase
    .from("proyectos")
    .select("id, nombre, codigo, estado, presupuesto_base, presupuesto_venta")
    .order("nombre")
  const todos = proyectos ?? []
  const activo = resolverProyectoActivo(todos, await getProyectoActivoId()) as (typeof todos)[number] | null

  const selector =
    todos.length > 0 ? <SelectorProyectoActivo proyectos={todos} proyectoActualId={activo?.id ?? null} /> : undefined

  if (!activo) {
    return (
      <div>
        <Header titulo="Auditoría contable" subtitulo="Sin proyectos" acciones={selector} />
        <FinanzasTabs actual="auditoria" />
      </div>
    )
  }

  const [{ data: acts }, { data: cos }, { data: facturas }] = await Promise.all([
    supabase
      .from("actividades")
      .select("id, codigo, nombre, costo_presupuesto, avance_porcentaje, disciplina_presupuesto, activa, excluir_de_avance")
      .eq("proyecto_id", activo.id),
    supabase
      .from("change_orders")
      .select("id, numero, titulo, impacto_costo")
      .eq("proyecto_id", activo.id)
      .in("estado", ["aprobado", "facturado", "cobrado"])
      .order("numero"),
    supabase
      .from("facturas_cliente")
      .select(
        "id, numero, descripcion, monto, amortizacion_anticipo, monto_cobrado, estado, fecha_emision, periodo_fin, change_order_id, es_anticipo, desglose_actividades"
      )
      .eq("proyecto_id", activo.id)
      .order("created_at", { ascending: true }),
  ])

  const coIds = (cos ?? []).map((c) => c.id as string)
  let actividadesCO: { actividad_id: string; change_order_id: string }[] = []
  if (coIds.length > 0) {
    const { data } = await supabase
      .from("change_order_actividades_creadas")
      .select("actividad_id, change_order_id")
      .in("change_order_id", coIds)
    actividadesCO = (data ?? []) as typeof actividadesCO
  }

  let asignaciones: AsignacionAud[] = []
  try {
    const { data } = await supabase
      .from("factura_cliente_asignaciones")
      .select("id, factura_id, tipo, actividad_id, change_order_id, concepto, valor_trabajo")
      .eq("proyecto_id", activo.id)
    asignaciones = (data ?? []) as AsignacionAud[]
  } catch { /* migración 161 sin correr */ }

  // Indirectos contratados (baseline del presupuesto)
  let indirectosContratados = 0
  try {
    const { data: bl } = await supabase
      .from("presupuestos")
      .select("id")
      .eq("proyecto_id", activo.id)
      .eq("es_baseline_actual", true)
      .limit(1)
      .maybeSingle()
    if (bl?.id) {
      const { data: pp } = await supabase
        .from("partidas_presupuesto")
        .select("monto_presupuestado")
        .eq("presupuesto_id", bl.id)
        .eq("tipo_recurso", "indirecto")
        .is("actividad_id", null)
      indirectosContratados = (pp ?? []).reduce((s, p) => s + Number(p.monto_presupuestado ?? 0), 0)
    }
  } catch { /* sin partidas */ }

  const resultado = calcularAuditoria({
    proyecto: {
      nombre: activo.nombre as string,
      codigo: activo.codigo as string,
      estado: activo.estado as string,
      presupuesto_base: activo.presupuesto_base as number | null,
      presupuesto_venta: activo.presupuesto_venta as number | null,
    },
    indirectosContratados,
    actividades: (acts ?? []) as ActividadAud[],
    actividadesCO,
    changeOrders: (cos ?? []) as COAud[],
    facturas: (facturas ?? []) as unknown as FacturaAud[],
    asignaciones,
  })

  return (
    <div>
      <Header
        titulo="Auditoría contable"
        subtitulo={`${activo.codigo} · ${activo.nombre}`}
        acciones={selector}
      />
      <FinanzasTabs actual="auditoria" />
      <AuditoriaClient
        proyectoId={activo.id as string}
        proyectoNombre={activo.nombre as string}
        proyectoCodigo={activo.codigo as string}
        resultado={resultado}
        asignaciones={asignaciones}
        generadoEn={new Date().toISOString()}
      />
    </div>
  )
}
