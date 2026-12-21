"use server"

import { createClient } from "@/lib/supabase/server"

const ROLES = ["dueno", "superadmin", "administrador", "project_manager"]
const MAX_BYTES = 4 * 1024 * 1024

export type PermisoLeido = {
  numero_permiso: string
  numero_proceso: string | null
  folio: string | null
  direccion: string | null
  fecha_emision: string | null // YYYY-MM-DD
  retenciones: { codigo: string; descripcion: string }[]
  inspecciones: { disciplina: string; clase_codigo: string; clase_nombre: string; codigo: string; nombre: string }[]
}

const PROMPT = `Lees la tarjeta de un permiso de construcción del condado de Miami-Dade ("Building Permit and Inspection Record") y extraes los datos.

Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional, con esta forma (usa null si un dato no aparece; NO inventes nada):
{
  "numero_permiso": string,            // "Permit #"
  "numero_proceso": string | null,     // "Process Number"
  "folio": string | null,              // "Folio"
  "direccion": string | null,          // "Job Site Address"
  "fecha_emision": "YYYY-MM-DD" | null,// "Issue Date" (viene como MM/DD/YYYY)
  "retenciones": [ { "codigo": "451", "descripcion": "DOOR BLOWER TEST REQ. AT FINAL" } ],   // tabla "Completion Holds": código de 3 dígitos + texto
  "inspecciones": [                    // TODAS las filas de "Required Inspections", de todas las clases
    { "disciplina": "building" | "mechanical" | "plumbing" | "electrical" | "fire" | "otros",
      "clase_codigo": "0002",          // el número de 4 dígitos del encabezado de la tabla, ej. "BUILDING - 0002 BUILDING (COUNTY)" -> "0002"
      "clase_nombre": "BUILDING (COUNTY)",
      "codigo": "004",                 // código de 3 dígitos de la inspección
      "nombre": "FOUNDATION/MONOLITHIC SLAB" }
  ]
}
Reglas: copia los números exactamente como están escritos; la disciplina sale de la palabra antes del guion en el encabezado de cada tabla (BUILDING, MECHANICAL, PLUMBING, ELECTRICAL); no repitas filas; incluye todas las tablas de inspecciones aunque tengan una sola fila.`

const texto = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s || null
}

export async function leerPermisoConIA(formData: FormData): Promise<{ datos?: PermisoLeido; error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado." }
  const { data: perfil } = await supabase.from("perfiles_usuario").select("rol").eq("id", user.id).single()
  if (!perfil || !ROLES.includes(perfil.rol)) return { error: "No tienes permiso para esto." }

  const archivo = formData.get("archivo")
  if (!(archivo instanceof File)) return { error: "Archivo inválido." }
  if (archivo.size > MAX_BYTES) return { error: "El archivo pasa de 4 MB." }
  const esPdf = archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name)
  const mediaImagen = archivo.type.startsWith("image/") ? archivo.type : "image/jpeg"

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return { error: "Falta configurar la clave de IA (ANTHROPIC_API_KEY)." }

  try {
    const base64 = Buffer.from(await archivo.arrayBuffer()).toString("base64")
    const bloque = esPdf
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } }
      : { type: "image", source: { type: "base64", media_type: mediaImagen, data: base64 } }

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 6000,
        system: PROMPT,
        messages: [{ role: "user", content: [bloque, { type: "text", text: "Extrae los datos del permiso en el formato indicado." }] }],
      }),
    })
    if (!res.ok) {
      console.error("leerPermisoConIA:", res.status, (await res.text()).slice(0, 400))
      return { error: `La IA no pudo leer el archivo (error ${res.status}).` }
    }
    const json = await res.json()
    const bloques: Array<{ type?: string; text?: string }> = Array.isArray(json?.content) ? json.content : []
    let salida = bloques.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n").trim()
    if (salida.startsWith("```")) salida = salida.replace(/^```(json)?/i, "").replace(/```$/, "").trim()
    const x = JSON.parse(salida)

    const numero = texto(x.numero_permiso)
    if (!numero) return { error: "No encontré el número de permiso en el archivo." }
    const fecha = texto(x.fecha_emision)

    const vistos = new Set<string>()
    const inspecciones = (Array.isArray(x.inspecciones) ? x.inspecciones : [])
      .map((i: any) => ({
        disciplina: String(i?.disciplina ?? "otros").toLowerCase(),
        clase_codigo: String(i?.clase_codigo ?? "").trim(),
        clase_nombre: String(i?.clase_nombre ?? "").trim(),
        codigo: String(i?.codigo ?? "").trim(),
        nombre: String(i?.nombre ?? "").trim(),
      }))
      .filter((i: PermisoLeido["inspecciones"][number]) => {
        if (!i.codigo || !i.nombre) return false
        const k = `${i.disciplina}|${i.clase_codigo}|${i.codigo}`
        if (vistos.has(k)) return false
        vistos.add(k)
        return true
      })

    const retenciones = (Array.isArray(x.retenciones) ? x.retenciones : [])
      .map((r: any) => ({ codigo: String(r?.codigo ?? "").trim(), descripcion: String(r?.descripcion ?? "").trim() }))
      .filter((r: { codigo: string }) => r.codigo)

    return {
      datos: {
        numero_permiso: numero,
        numero_proceso: texto(x.numero_proceso),
        folio: texto(x.folio),
        direccion: texto(x.direccion),
        fecha_emision: fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null,
        retenciones,
        inspecciones,
      },
    }
  } catch (err) {
    console.error("leerPermisoConIA:", err)
    return { error: "No se pudo interpretar el archivo." }
  }
}
