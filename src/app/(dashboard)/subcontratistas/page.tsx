import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { Header } from "@/components/layout/header"
import {
  SubcontratistasClient,
  type Subcontratista,
  type Subcontrato,
  type ProyectoOpcion,
  type ActividadOpcion,
  type DocumentoSub,
} from "./subcontratistas-client"

// La lectura de formularios PDF con IA puede tardar más que el límite por defecto
export const maxDuration = 60

const ROLES_GESTION =["project_manager", "administrador", "dueno", "superadmin"]
const ROLES_BORRAN = ["administrador", "dueno", "superadmin"]

export default async function SubcontratistasPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", user.id)
    .single()
  if (!perfil || !ROLES_GESTION.includes(perfil.rol)) redirect("/sin-acceso")

  // Contratos: con retencion_pct (migración 168); si aún no existe la columna, sin ella
  let contratosRes = await supabase
    .from("subcontratos")
    .select("id, subcontratista_id, proyecto_id, alcance, monto_contrato, fecha_inicio, fecha_fin, estado, notas, retencion_pct")
    .order("created_at", { ascending: false })
  if (contratosRes.error) {
    contratosRes = await supabase
      .from("subcontratos")
      .select("id, subcontratista_id, proyecto_id, alcance, monto_contrato, fecha_inicio, fecha_fin, estado, notas")
      .order("created_at", { ascending: false }) as typeof contratosRes
  }

  // Facturas enviadas por los subcontratistas que esperan aprobación
  const pendientesPorContrato: Record<string, number> = {}
  try {
    const { data: pend } = await supabase.from("subcontrato_facturas").select("subcontrato_id").eq("estado", "enviada")
    for (const p of (pend ?? []) as { subcontrato_id: string }[]) {
      pendientesPorContrato[p.subcontrato_id] = (pendientesPorContrato[p.subcontrato_id] ?? 0) + 1
    }
  } catch { /* migración 168 no aplicada */ }

  const [{ data: subs }, { data: proyectos }, { data: actividades }, { data: asignaciones }, { data: documentos }] =
    await Promise.all([
      supabase.from("subcontratistas").select("*").eq("empresa_id", perfil.empresa_id).order("nombre_compania"),
      supabase
        .from("proyectos")
        .select("id, codigo, nombre")
        .eq("empresa_id", perfil.empresa_id)
        .eq("activo", true)
        .order("nombre"),
      supabase
        .from("actividades")
        .select("id, proyecto_id, codigo, nombre")
        .eq("activa", true)
        .order("codigo"),
      supabase.from("subcontrato_actividades").select("subcontrato_id, actividad_id"),
      supabase
        .from("subcontratista_documentos")
        .select("id, subcontratista_id, tipo, nombre_archivo, storage_path, fecha_vence, notas, created_at")
        .order("created_at", { ascending: false }),
    ])

  const actPorContrato = new Map<string, string[]>()
  for (const a of (asignaciones ?? []) as { subcontrato_id: string; actividad_id: string }[]) {
    const arr = actPorContrato.get(a.subcontrato_id) ?? []
    arr.push(a.actividad_id)
    actPorContrato.set(a.subcontrato_id, arr)
  }

  const contratosConActs: Subcontrato[] = ((contratosRes.data ?? []) as unknown as Omit<Subcontrato, "actividad_ids">[]).map((c) => ({
    ...c,
    monto_contrato: Number(c.monto_contrato ?? 0),
    retencion_pct: Number(c.retencion_pct ?? 0),
    actividad_ids: actPorContrato.get(c.id) ?? [],
  }))

  const activos = (subs ?? []).filter((s) => s.activo).length

  return (
    <div>
      <Header
        titulo="Subcontratistas"
        subtitulo={`${(subs ?? []).length} registrados · ${activos} activos · ${contratosConActs.filter((c) => c.estado === "activo").length} contratos activos`}
      />
      <SubcontratistasClient
        subcontratistas={(subs ?? []) as Subcontratista[]}
        contratos={contratosConActs}
        proyectos={(proyectos ?? []) as ProyectoOpcion[]}
        actividades={(actividades ?? []) as ActividadOpcion[]}
        documentos={(documentos ?? []) as DocumentoSub[]}
        empresaId={perfil.empresa_id}
        puedeBorrar={ROLES_BORRAN.includes(perfil.rol)}
        puedeFacturas={ROLES_BORRAN.includes(perfil.rol)}
        pendientesPorContrato={pendientesPorContrato}
      />
    </div>
  )
}
