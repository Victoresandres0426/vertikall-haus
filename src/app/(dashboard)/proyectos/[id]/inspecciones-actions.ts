"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import {
  PLANTILLA_MIAMI_DADE,
  RETENCIONES_MIAMI_DADE,
  URL_SOLICITUD_MIAMI_DADE,
  TEL_INSPECCIONES_MIAMI_DADE,
  TEL_BOMBEROS_MIAMI_DADE,
  sugerirActividades,
  buscarPlantilla,
  retencionPlantilla,
} from "@/lib/inspecciones/plantilla"
import type { PermisoLeido } from "./inspecciones-ia"

const ROLES = ["dueno", "superadmin", "administrador", "project_manager"]

async function contexto() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" as const }
  const { data: perfil } = await supabase.from("perfiles_usuario").select("rol, empresa_id").eq("id", user.id).single()
  if (!perfil || !ROLES.includes(perfil.rol)) return { error: "No tienes permiso para esto" as const }
  return { supabase, empresaId: perfil.empresa_id as string }
}

function refrescar(proyectoId: string) {
  revalidatePath("/dashboard")
  revalidatePath(`/proyectos/${proyectoId}`)
}

export type DatosPermiso = {
  numero_permiso: string
  numero_proceso?: string
  folio?: string
  direccion?: string
  fecha_emision?: string
  usar_plantilla: boolean
  // Si viene de la lectura del PDF, se usan SUS inspecciones y retenciones
  // (en lugar de la lista estándar).
  leido?: Pick<PermisoLeido, "inspecciones" | "retenciones"> | null
}

// Crea el permiso y, si se pide, carga la lista estándar de Miami-Dade ya ligada
// (por nombre) a las actividades del proyecto. Las ligas se pueden corregir luego.
export async function crearPermiso(proyectoId: string, d: DatosPermiso): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const { supabase, empresaId } = ctx

  const numero = d.numero_permiso.trim()
  if (!numero) return { error: "Escribe el número de permiso" }

  const { data: permiso, error } = await supabase
    .from("proyecto_permisos")
    .insert({
      empresa_id: empresaId,
      proyecto_id: proyectoId,
      numero_permiso: numero,
      numero_proceso: d.numero_proceso?.trim() || null,
      folio: d.folio?.trim() || null,
      direccion: d.direccion?.trim() || null,
      fecha_emision: d.fecha_emision || null,
      url_solicitud: URL_SOLICITUD_MIAMI_DADE,
      telefono_inspecciones: TEL_INSPECCIONES_MIAMI_DADE,
      telefono_bomberos: TEL_BOMBEROS_MIAMI_DADE,
      retenciones: d.leido
        ? d.leido.retenciones.map((r) => ({
            codigo: r.codigo,
            descripcion: retencionPlantilla(r.codigo)?.descripcion ?? r.descripcion,
            cumplida: false,
          }))
        : d.usar_plantilla ? RETENCIONES_MIAMI_DADE : [],
    })
    .select("id")
    .single()

  if (error) {
    if (error.message.includes("proyecto_permisos")) return { error: "Falta correr la migración 171 en Supabase." }
    if (error.message.includes("duplicate")) return { error: "Ese permiso ya está cargado en este proyecto." }
    return { error: error.message }
  }

  if (d.leido || d.usar_plantilla) {
    const { data: acts } = await supabase
      .from("actividades")
      .select("id, nombre, procesos ( nombre )")
      .eq("proyecto_id", proyectoId)
      .eq("activa", true)
    const actividades = ((acts ?? []) as any[]).map((a) => ({
      id: a.id as string,
      nombre: a.nombre as string,
      proceso: (a.procesos?.nombre as string | undefined) ?? null,
    }))

    // Lista de inspecciones a crear: lo leído del PDF (emparejado con la
    // plantilla para saber la etapa y las actividades) o la plantilla completa.
    type Fila = { clave: string | null; etapa: string; etapaOrden: number; area: string; codigo: string; nombre: string; palabras: string[]; depende: string[] }
    let lista: Fila[] = []
    if (d.leido && d.leido.inspecciones.length > 0) {
      lista = d.leido.inspecciones.map((i) => {
        const t = buscarPlantilla(i.disciplina, i.clase_codigo, i.codigo)
        return t
          ? { clave: t.clave, etapa: t.etapa, etapaOrden: t.etapaOrden, area: t.area, codigo: t.codigo, nombre: t.nombre, palabras: t.palabras, depende: t.depende ?? [] }
          : {
              clave: null,
              etapa: "7. Otras inspecciones (revisa cuándo pedirlas)",
              etapaOrden: 7,
              area: `${i.disciplina.charAt(0).toUpperCase()}${i.disciplina.slice(1)} · ${i.clase_nombre || i.clase_codigo}`,
              codigo: i.codigo,
              nombre: i.nombre,
              palabras: [],
              depende: [],
            }
      })
    } else {
      lista = PLANTILLA_MIAMI_DADE.map((p) => ({
        clave: p.clave, etapa: p.etapa, etapaOrden: p.etapaOrden, area: p.area, codigo: p.codigo,
        nombre: p.nombre, palabras: p.palabras, depende: p.depende ?? [],
      }))
    }

    const filas = lista.map((p, idx) => ({
      empresa_id: empresaId,
      proyecto_id: proyectoId,
      permiso_id: permiso.id,
      etapa: p.etapa,
      etapa_orden: p.etapaOrden,
      area: p.area,
      codigo: p.codigo,
      nombre: p.nombre,
      orden: idx,
      actividades_ids: p.palabras.length ? sugerirActividades(p.palabras, actividades) : [],
    }))
    const { data: creadas, error: errIns } = await supabase.from("proyecto_inspecciones").insert(filas).select("id, orden")
    if (errIns) return { error: errIns.message }

    // dependencias (framing <- rough, final <- finales): se resuelven por clave
    const idPorClave = new Map<string, string>()
    for (const c of (creadas ?? []) as { id: string; orden: number }[]) {
      const k = lista[c.orden].clave
      if (k) idPorClave.set(k, c.id)
    }
    for (const p of lista) {
      if (!p.clave || !p.depende.length) continue
      const id = idPorClave.get(p.clave)
      const deps = p.depende.map((k) => idPorClave.get(k)).filter(Boolean) as string[]
      if (id && deps.length) await supabase.from("proyecto_inspecciones").update({ depende_de: deps }).eq("id", id)
    }
  }

  refrescar(proyectoId)
  return {}
}

export async function vincularActividades(
  proyectoId: string,
  inspeccionId: string,
  actividadesIds: string[]
): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const { error } = await ctx.supabase
    .from("proyecto_inspecciones")
    .update({ actividades_ids: actividadesIds })
    .eq("id", inspeccionId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}

export async function actualizarInspeccion(
  proyectoId: string,
  inspeccionId: string,
  campos: {
    estado?: "pendiente" | "solicitada" | "aprobada" | "rechazada" | "no_aplica"
    fecha_solicitud?: string | null
    fecha_inspeccion?: string | null
    nota?: string | null
    umbral_pct?: number
  }
): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  if (campos.umbral_pct !== undefined && (campos.umbral_pct < 1 || campos.umbral_pct > 100)) {
    return { error: "El porcentaje debe estar entre 1 y 100" }
  }
  const { error } = await ctx.supabase.from("proyecto_inspecciones").update(campos).eq("id", inspeccionId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}

export async function eliminarInspeccion(proyectoId: string, inspeccionId: string): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const { error } = await ctx.supabase.from("proyecto_inspecciones").delete().eq("id", inspeccionId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}

export async function actualizarRetencion(
  proyectoId: string,
  permisoId: string,
  codigo: string,
  cumplida: boolean
): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const { data: permiso } = await ctx.supabase.from("proyecto_permisos").select("retenciones").eq("id", permisoId).single()
  if (!permiso) return { error: "Permiso no encontrado" }
  const nuevas = ((permiso.retenciones ?? []) as { codigo: string; descripcion: string; cumplida: boolean }[]).map((r) =>
    r.codigo === codigo ? { ...r, cumplida } : r
  )
  const { error } = await ctx.supabase.from("proyecto_permisos").update({ retenciones: nuevas }).eq("id", permisoId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}

export async function actualizarContactoPermiso(
  proyectoId: string,
  permisoId: string,
  datos: { jurisdiccion: string; url_solicitud: string; telefono_inspecciones: string; telefono_bomberos: string }
): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const url = datos.url_solicitud.trim()
  if (!/^https?:\/\//i.test(url)) return { error: "El enlace debe empezar con https://" }
  const { error } = await ctx.supabase
    .from("proyecto_permisos")
    .update({
      jurisdiccion: datos.jurisdiccion.trim() || "Jurisdicción",
      url_solicitud: url,
      telefono_inspecciones: datos.telefono_inspecciones.trim() || null,
      telefono_bomberos: datos.telefono_bomberos.trim() || null,
    })
    .eq("id", permisoId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}

export async function eliminarPermiso(proyectoId: string, permisoId: string): Promise<{ error?: string }> {
  const ctx = await contexto()
  if ("error" in ctx) return { error: ctx.error }
  const { error } = await ctx.supabase.from("proyecto_permisos").delete().eq("id", permisoId)
  if (error) return { error: error.message }
  refrescar(proyectoId)
  return {}
}
