import type { SupabaseClient } from "@supabase/supabase-js"

// Cuántas inspecciones "toca pedir" hay entre los proyectos que el usuario ve:
// pendientes o rechazadas cuyas actividades ligadas ya pasaron el umbral de
// avance real. Si la migración 171 no ha corrido, devuelve 0.
export async function contarInspeccionesPorPedir(supabase: SupabaseClient): Promise<number> {
  try {
    const { data: insp, error } = await supabase
      .from("proyecto_inspecciones")
      .select("actividades_ids, umbral_pct")
      .in("estado", ["pendiente", "rechazada"])
    if (error || !insp || insp.length === 0) return 0

    const filas = insp as { actividades_ids: string[]; umbral_pct: number }[]
    const ids = Array.from(new Set(filas.flatMap((f) => f.actividades_ids ?? [])))
    if (ids.length === 0) return 0

    const { data: acts } = await supabase.from("actividades").select("id, avance_porcentaje").in("id", ids)
    const avance = new Map(((acts ?? []) as { id: string; avance_porcentaje: number | null }[]).map((a) => [a.id, a.avance_porcentaje ?? 0]))

    return filas.filter((f) => {
      const lig = (f.actividades_ids ?? []).filter((id) => avance.has(id))
      return lig.length > 0 && Math.min(...lig.map((id) => avance.get(id)!)) >= f.umbral_pct
    }).length
  } catch {
    return 0
  }
}
