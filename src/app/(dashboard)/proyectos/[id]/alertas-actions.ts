"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function registrarDecision(
  alertaId: string,
  alternativaSeleccionada: string,
  labelAlternativa: string
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("id, rol, empresa_id, nombre_completo")
    .eq("id", user.id)
    .single()

  if (!perfil) return { error: "Sin perfil de usuario" }

  const { data: alerta } = await supabase
    .from("alertas")
    .select("proyecto_id, actividad_id, titulo")
    .eq("id", alertaId)
    .single()

  if (!alerta) return { error: "Alerta no encontrada" }

  const { data: decision, error: errDecision } = await supabase
    .from("decisiones")
    .insert({
      proyecto_id: alerta.proyecto_id,
      alerta_id: alertaId,
      actividad_id: alerta.actividad_id,
      descripcion: `Decisión sobre: ${alerta.titulo}`,
      alternativa_seleccionada: alternativaSeleccionada,
      razon: `Opción seleccionada: ${labelAlternativa}`,
      aprobado_por: perfil.id,
      rol_aprobador: perfil.rol,
    })
    .select("id")
    .single()

  if (errDecision) return { error: errDecision.message }

  const { error: errAlerta } = await supabase
    .from("alertas")
    .update({ estado: "en_revision", decision_tomada_id: decision.id })
    .eq("id", alertaId)

  if (errAlerta) return { error: errAlerta.message }

  revalidatePath("/dashboard")
  revalidatePath(`/proyectos/${alerta.proyecto_id}`)
  return {}
}

export type ResultadoArchivo = "resuelta_con_accion" | "sin_solucion" | "no_aplica"

// Archiva una alerta: sale de la lista de activas pero se conserva en el
// historial del proyecto con su resultado y una nota (qué pasó / qué se
// aprendió) para el análisis final.
export async function archivarAlerta(
  alertaId: string,
  resultado: ResultadoArchivo,
  nota: string
): Promise<{ error?: string }> {
  if (!["resuelta_con_accion", "sin_solucion", "no_aplica"].includes(resultado)) {
    return { error: "Resultado no válido" }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: alerta } = await supabase
    .from("alertas")
    .select("id, proyecto_id, estado")
    .eq("id", alertaId)
    .single()
  if (!alerta) return { error: "Alerta no encontrada" }
  if (!["activa", "en_revision"].includes(alerta.estado)) return { error: "Esta alerta ya estaba cerrada" }

  const ahora = new Date().toISOString()
  const { error } = await supabase
    .from("alertas")
    .update({
      estado: resultado === "resuelta_con_accion" ? "resuelta" : "descartada",
      resultado,
      nota_cierre: nota.trim() || null,
      cerrada_at: ahora,
      archivada: true,
      archivada_por: user.id,
      updated_at: ahora,
    })
    .eq("id", alertaId)

  if (error) {
    if (error.message.includes("archivada") || error.message.includes("resultado")) {
      return { error: "Falta correr la migración 170 en Supabase." }
    }
    return { error: error.message }
  }

  revalidatePath("/dashboard")
  revalidatePath(`/proyectos/${alerta.proyecto_id}`)
  return {}
}
