"use server"

import { createClient } from "@/lib/supabase/server"
import { CONOCIMIENTO_APP } from "@/lib/ayuda/conocimiento"

export type MensajeAyuda = { role: "user" | "assistant"; content: string }

const MODELO = "claude-sonnet-5-5"
const LIMITE_DIARIO = 3
const MAX_MENSAJES = 12
const MAX_CARACTERES = 1500

const NOMBRES_ROL: Record<string, string> = {
  dueno: "dueño",
  superadmin: "superadmin",
  administrador: "administrador",
  project_manager: "project manager",
  capataz: "capataz",
  cliente: "cliente (portal)",
  colaborador_externo: "colaborador externo (portal)",
  subcontratista: "subcontratista (portal)",
}

export async function preguntarAyuda(
  historial: MensajeAyuda[],
  ruta: string
): Promise<{ respuesta?: string; error?: string; restantes?: number }> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return { error: "El asistente aún no está configurado (falta ANTHROPIC_API_KEY en Vercel)." }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Sesión vencida. Vuelve a iniciar sesión." }

  // Rol efectivo (respeta "Ver como" del dueño)
  let rol = "usuario"
  try {
    const { data } = await supabase.rpc("get_rol_usuario")
    if (typeof data === "string" && data) rol = data
  } catch { /* se queda genérico */ }

  const mensajes = (historial ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_MENSAJES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CARACTERES) }))
  if (mensajes.length === 0 || mensajes[mensajes.length - 1].role !== "user") {
    return { error: "Escribe tu pregunta." }
  }
  // La API exige que el primer mensaje sea del usuario
  while (mensajes.length > 0 && mensajes[0].role !== "user") mensajes.shift()

  // Límite diario por persona (migración 167)
  const { data: restantesRaw, error: errLimite } = await supabase.rpc("ayuda_consumir_pregunta", { p_limite: LIMITE_DIARIO })
  if (errLimite) {
    console.error("ayuda_consumir_pregunta:", errLimite)
    return { error: "El asistente aún no está listo (falta correr la migración 167 en Supabase)." }
  }
  const restantes = Number(restantesRaw)
  if (restantes < 0) {
    return { error: `Llegaste al límite de ${LIMITE_DIARIO} preguntas por hoy. Mañana podrás hacer más.`, restantes: 0 }
  }
  const devolver = async () => { try { await supabase.rpc("ayuda_devolver_pregunta") } catch { /* best-effort */ } }

  const sistema = `Eres el asistente de ayuda integrado en la app Vertikall Haus. Respondes dudas sobre cómo funciona y cómo hacer cosas en la app.

Usuario actual: rol "${NOMBRES_ROL[rol] ?? rol}". Pantalla actual: ${String(ruta).slice(0, 200)}.
Responde en el mismo idioma en que te escriben (normalmente español), de forma breve y clara, con pasos numerados cuando haya que hacer algo. Explica solo lo que ese rol puede hacer; si algo requiere otro rol (por ejemplo el dueño), dilo.

${CONOCIMIENTO_APP}`

  try {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 800,
        system: sistema,
        messages: mensajes,
      }),
    })
    if (!resp.ok) {
      console.error("preguntarAyuda API error:", resp.status, await resp.text().catch(() => ""))
      await devolver()
      return { error: "El asistente no pudo responder ahora. Intenta de nuevo en un momento.", restantes: restantes + 1 }
    }
    const json = (await resp.json()) as { content?: { type: string; text?: string }[] }
    const texto = (json.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim()
    if (!texto) {
      await devolver()
      return { error: "No obtuve respuesta. Intenta reformular la pregunta.", restantes: restantes + 1 }
    }
    return { respuesta: texto, restantes }
  } catch (e) {
    console.error("preguntarAyuda falló:", e)
    await devolver()
    return { error: "No se pudo contactar al asistente. Revisa tu conexión.", restantes: restantes + 1 }
  }
}
