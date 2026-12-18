"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function guardarFacturaSub(input: {
  facturaId: string | null
  subcontratoId: string
  numero: string
  fecha: string
  descripcion: string
  lineas: { concepto: string; monto: number }[]
  archivoPath: string | null
  archivoNombre: string | null
  enviar: boolean
}): Promise<{ error?: string; id?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data, error } = await supabase.rpc("sub_guardar_factura", {
    p_factura_id: input.facturaId,
    p_subcontrato_id: input.subcontratoId,
    p_numero: input.numero,
    p_fecha: input.fecha || null,
    p_descripcion: input.descripcion,
    p_lineas: input.lineas,
    p_archivo_path: input.archivoPath,
    p_archivo_nombre: input.archivoNombre,
    p_enviar: input.enviar,
  })
  if (error) {
    console.error("sub_guardar_factura:", error)
    return {
      error: error.message?.includes("sub_guardar_factura")
        ? "Falta correr la migración 168 en Supabase."
        : "No se pudo guardar la factura.",
    }
  }
  const res = data as { ok: boolean; error?: string; id?: string }
  if (!res.ok) return { error: res.error ?? "No se pudo guardar la factura." }

  revalidatePath("/portal-cliente/mis-facturas")
  revalidatePath("/subcontratistas")
  return { id: res.id }
}

export async function eliminarFacturaSub(facturaId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data, error } = await supabase.rpc("sub_eliminar_factura", { p_factura_id: facturaId })
  if (error) return { error: "No se pudo borrar la factura." }
  const res = data as { ok: boolean; error?: string; archivo_path?: string | null }
  if (!res.ok) return { error: res.error ?? "No se pudo borrar la factura." }

  if (res.archivo_path) {
    await supabase.storage.from("subcontratista-facturas").remove([res.archivo_path]).catch(() => undefined)
  }
  revalidatePath("/portal-cliente/mis-facturas")
  return {}
}
