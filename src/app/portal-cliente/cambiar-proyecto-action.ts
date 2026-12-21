"use server"

import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"

export async function cambiarProyectoPortal(proyectoId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc("portal_cambiar_proyecto", { p_proyecto_id: proyectoId })
  if (error) return { error: error.message }
  revalidatePath("/portal-cliente", "layout")
  return {}
}
