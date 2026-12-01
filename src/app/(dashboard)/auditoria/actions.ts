"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export type LineaAsignacion = {
  tipo: "actividad" | "change_order" | "indirectos" | "utilidad" | "otro"
  actividad_id?: string | null
  change_order_id?: string | null
  concepto?: string | null
  valor_trabajo: number
}

const ROLES = ["administrador", "dueno", "superadmin"]

// Reemplaza TODAS las asignaciones de una factura manual por las nuevas
// (qué actividades/CO cubre y cuánto valor de trabajo). La auditoría las usa
// para saber qué parte del contrato ya se cobró con esa factura.
export async function guardarAsignacionesFactura(
  facturaId: string,
  lineas: LineaAsignacion[]
): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase.from("perfiles_usuario").select("rol").eq("id", user.id).single()
  if (!perfil || !ROLES.includes(perfil.rol)) return { error: "No tienes permisos para esto" }

  const { data: factura } = await supabase
    .from("facturas_cliente")
    .select("id, proyecto_id")
    .eq("id", facturaId)
    .maybeSingle()
  if (!factura) return { error: "Factura no encontrada" }

  const limpias = lineas
    .filter((l) => Number(l.valor_trabajo) !== 0 && !isNaN(Number(l.valor_trabajo))) // negativo = nota de crédito
    .map((l) => ({
      factura_id: facturaId,
      proyecto_id: factura.proyecto_id as string,
      tipo: l.tipo,
      actividad_id: l.tipo === "actividad" ? l.actividad_id ?? null : null,
      change_order_id: l.tipo === "change_order" ? l.change_order_id ?? null : null,
      concepto: l.concepto ?? null,
      valor_trabajo: Math.round(Number(l.valor_trabajo) * 100) / 100,
    }))

  const { error: errDel } = await supabase.from("factura_cliente_asignaciones").delete().eq("factura_id", facturaId)
  if (errDel) {
    return {
      error: errDel.message.includes("factura_cliente_asignaciones")
        ? "Falta correr la migración 161 en Supabase."
        : "No se pudieron guardar las asignaciones: " + errDel.message,
    }
  }
  if (limpias.length > 0) {
    const { error } = await supabase.from("factura_cliente_asignaciones").insert(limpias)
    if (error) return { error: "No se pudieron guardar las asignaciones: " + error.message }
  }

  revalidatePath("/auditoria")
  revalidatePath("/facturas")
  return {}
}
