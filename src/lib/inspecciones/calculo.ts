// Cálculo del estado de cada inspección a partir del avance REAL de las
// actividades ligadas. Función pura, sin acceso a datos.

export type InspeccionDB = {
  id: string
  permiso_id: string
  etapa: string
  etapa_orden: number
  area: string
  codigo: string
  nombre: string
  orden: number
  actividades_ids: string[]
  umbral_pct: number
  depende_de: string[]
  estado: "pendiente" | "solicitada" | "aprobada" | "rechazada" | "no_aplica"
  fecha_solicitud: string | null
  fecha_inspeccion: string | null
  nota: string | null
}

export type ActividadAvance = { id: string; codigo: string; nombre: string; proceso: string; avance: number }

export type InspeccionCalculada = InspeccionDB & {
  vinculadas: number
  avancePct: number | null // promedio de las actividades ligadas
  minPct: number | null    // la actividad más atrasada de las ligadas
  lista: boolean           // todas las ligadas ya alcanzaron el umbral
  porPedir: boolean        // lista y todavía hay que solicitarla (o re-solicitarla)
  bloqueadaPor: string[]   // inspecciones previas aún sin aprobar
}

export function calcularInspecciones(
  inspecciones: InspeccionDB[],
  actividades: ActividadAvance[]
): InspeccionCalculada[] {
  const act = new Map(actividades.map((a) => [a.id, a]))
  const porId = new Map(inspecciones.map((i) => [i.id, i]))

  return inspecciones.map((i) => {
    const ligadas = i.actividades_ids.map((id) => act.get(id)).filter(Boolean) as ActividadAvance[]
    const avances = ligadas.map((a) => a.avance)
    const avancePct = avances.length ? avances.reduce((s, v) => s + v, 0) / avances.length : null
    const minPct = avances.length ? Math.min(...avances) : null
    const lista = ligadas.length > 0 && minPct !== null && minPct >= i.umbral_pct
    const pendienteDeSolicitar = i.estado === "pendiente" || i.estado === "rechazada"
    const bloqueadaPor = i.depende_de
      .map((id) => porId.get(id))
      .filter((d): d is InspeccionDB => !!d && d.estado !== "aprobada" && d.estado !== "no_aplica")
      .map((d) => `${d.codigo} ${d.nombre}`)
    return {
      ...i,
      vinculadas: ligadas.length,
      avancePct,
      minPct,
      lista,
      porPedir: lista && pendienteDeSolicitar,
      bloqueadaPor,
    }
  })
}

// El permiso vence 180 días después de la emisión o de la última inspección aprobada.
export function vencimientoPermiso(
  fechaEmision: string | null,
  inspecciones: Pick<InspeccionDB, "estado" | "fecha_inspeccion">[]
): { fecha: string; dias: number } | null {
  const fechas = [
    fechaEmision,
    ...inspecciones.filter((i) => i.estado === "aprobada").map((i) => i.fecha_inspeccion),
  ].filter(Boolean) as string[]
  if (fechas.length === 0) return null
  const ordenadas = fechas.sort()
  const base = ordenadas[ordenadas.length - 1]
  const d = new Date(base + "T00:00:00Z")
  d.setUTCDate(d.getUTCDate() + 180)
  const hoy = new Date()
  const hoyUTC = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())
  return { fecha: d.toISOString().slice(0, 10), dias: Math.round((d.getTime() - hoyUTC) / 86_400_000) }
}

// Texto listo para pegar al solicitar la inspección en línea o por teléfono.
export function textoSolicitud(
  p: { numero_permiso: string; direccion: string | null; folio: string | null; numero_proceso: string | null },
  i: { codigo: string; nombre: string; area: string }
): string {
  return [
    `Permit #: ${p.numero_permiso}`,
    `Inspection type: ${i.codigo} ${i.nombre} (${i.area})`,
    p.direccion ? `Job site address: ${p.direccion}` : null,
    p.folio ? `Folio: ${p.folio}` : null,
    p.numero_proceso ? `Process number: ${p.numero_proceso}` : null,
  ].filter(Boolean).join("\n")
}
