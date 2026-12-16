"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

const ROLES_EDITAN_CLIENTE = ["project_manager", "administrador", "dueno", "superadmin"]

export async function actualizarClienteEmail(proyectoId: string, email: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar el contacto del cliente" }
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Correo inválido" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ cliente_email: email || null })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarClienteEmail error:", error)
    return { error: "Error al guardar el correo." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

// Idioma en el que se manda el correo de estimación y se muestra la
// sección "Facturas" del portal del cliente (ver migración 092). No
// traduce el resto del portal (cronograma, reportes) -- eso queda
// pendiente para otra fase.
export async function actualizarIdiomaCliente(proyectoId: string, idioma: "es" | "en"): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar el idioma del cliente" }
  }

  if (idioma !== "es" && idioma !== "en") {
    return { error: "Idioma inválido" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ idioma_cliente: idioma })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarIdiomaCliente error:", error)
    return { error: "Error al guardar el idioma." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

export async function actualizarCoordenadas(proyectoId: string, lat: number, lng: number): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar la ubicación" }
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { error: "Coordenadas fuera de rango" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ coordenadas: { lat, lng } })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarCoordenadas error:", error)
    return { error: "Error al guardar las coordenadas." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

export async function actualizarClienteTelefono(proyectoId: string, telefono: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar el contacto del cliente" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ cliente_telefono: telefono || null })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarClienteTelefono error:", error)
    return { error: "Error al guardar el teléfono." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

export async function actualizarHoraEntrada(proyectoId: string, hora: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar la hora de entrada" }
  }

  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
    return { error: "Hora inválida (usa HH:MM)" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ hora_entrada_esperada: hora || null })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarHoraEntrada error:", error)
    return { error: "Error al guardar la hora de entrada." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

// Zonas horarias que puede tener un proyecto -- cubre México y las
// zonas de EE.UU. donde ya sabemos que hay obras (ver migración 067,
// caso Radnor Residence en Miami). Se valida contra esta lista fija
// en vez de aceptar cualquier texto para evitar un IANA inválido que
// rompería silenciosamente los cálculos de "hoy"/"ahora" del check-in.
const ZONAS_HORARIAS_VALIDAS = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Mexico_City",
  "America/Tijuana",
  "America/Hermosillo",
  "America/Mazatlan",
  "America/Cancun",
]

// % de Indirectos+Contingencia+Margen que se aplica automáticamente
// sobre el costo directo (material+mano de obra) al registrar un Change
// Order (migración 126) -- mismo candado de permisos que el resto de los
// campos de la
// ficha del proyecto.
export async function actualizarMargenCO(proyectoId: string, margenPct: number): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar el margen de Change Orders" }
  }

  if (!Number.isFinite(margenPct) || margenPct < 0 || margenPct > 100) {
    return { error: "El margen debe ser un número entre 0 y 100" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ margen_co_pct: margenPct })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarMargenCO error:", error)
    return { error: "Error al guardar el margen." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  revalidatePath("/change-orders")
  return {}
}

export async function actualizarZonaHoraria(proyectoId: string, zonaHoraria: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para editar la zona horaria" }
  }

  if (!ZONAS_HORARIAS_VALIDAS.includes(zonaHoraria)) {
    return { error: "Zona horaria inválida" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ zona_horaria: zonaHoraria })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarZonaHoraria error:", error)
    return { error: "Error al guardar la zona horaria." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  revalidatePath(`/gantt/${proyectoId}`)
  revalidatePath(`/gantt/${proyectoId}/editar`)
  return {}
}

const ESTADOS_VALIDOS = ["activo", "pausado", "completado", "cancelado"]

export async function actualizarEstadoProyecto(proyectoId: string, nuevoEstado: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para cambiar el estado del proyecto" }
  }

  if (!ESTADOS_VALIDOS.includes(nuevoEstado)) {
    return { error: "Estado inválido" }
  }

  const { error } = await supabase
    .from("proyectos")
    .update({ estado: nuevoEstado })
    .eq("id", proyectoId)

  if (error) {
    console.error("actualizarEstadoProyecto error:", error)
    return { error: "Error al actualizar el estado." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  revalidatePath("/proyectos")
  return {}
}

export async function crearProyecto(formData: FormData): Promise<{ error?: string; id?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_EDITAN_CLIENTE.includes(perfil.rol)) {
    return { error: "No tienes permisos para crear proyectos" }
  }

  const codigo = (formData.get("codigo") as string)?.trim()
  const nombre = (formData.get("nombre") as string)?.trim()
  const fecha_inicio_plan = (formData.get("fecha_inicio_plan") as string) || ""
  const fecha_fin_plan = (formData.get("fecha_fin_plan") as string) || ""

  if (!codigo) return { error: "El código es obligatorio" }
  if (!nombre) return { error: "El nombre es obligatorio" }
  if (!fecha_inicio_plan || !fecha_fin_plan) {
    return { error: "Las fechas de inicio y fin son obligatorias" }
  }
  if (fecha_fin_plan < fecha_inicio_plan) {
    return { error: "La fecha de fin no puede ser anterior a la de inicio" }
  }

  const presupuesto_venta = parseFloat(formData.get("presupuesto_venta") as string)
  const presupuesto_base = parseFloat(formData.get("presupuesto_base") as string)
  const margen_objetivo = parseFloat(formData.get("margen_objetivo") as string)

  const cliente_email = (formData.get("cliente_email") as string)?.trim() || null
  if (cliente_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cliente_email)) {
    return { error: "Correo del cliente inválido" }
  }

  const cliente_telefono = (formData.get("cliente_telefono") as string)?.trim() || null

  const latStr = (formData.get("lat") as string)?.trim()
  const lngStr = (formData.get("lng") as string)?.trim()
  let coordenadas: { lat: number; lng: number } | null = null
  if (latStr && lngStr) {
    const lat = parseFloat(latStr)
    const lng = parseFloat(lngStr)
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { error: "Coordenadas GPS fuera de rango" }
    }
    coordenadas = { lat, lng }
  }

  const hora_entrada_esperada = (formData.get("hora_entrada_esperada") as string) || null
  if (hora_entrada_esperada && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora_entrada_esperada)) {
    return { error: "Hora de entrada esperada inválida" }
  }

  const { data, error } = await supabase
    .from("proyectos")
    .insert({
      empresa_id: perfil.empresa_id,
      codigo,
      nombre,
      cliente: (formData.get("cliente") as string)?.trim() || null,
      cliente_email,
      cliente_telefono,
      coordenadas,
      hora_entrada_esperada,
      ubicacion: (formData.get("ubicacion") as string)?.trim() || null,
      fecha_inicio_plan,
      fecha_fin_plan,
      presupuesto_venta: isNaN(presupuesto_venta) ? 0 : presupuesto_venta,
      presupuesto_base: isNaN(presupuesto_base) ? 0 : presupuesto_base,
      margen_objetivo: isNaN(margen_objetivo) ? 0 : margen_objetivo,
      estado: "activo",
      activo: true,
    })
    .select("id")
    .single()

  if (error) {
    console.error("crearProyecto error:", error)
    if (error.code === "23505") return { error: "Ya existe un proyecto con ese código" }
    return { error: "Error al crear el proyecto." }
  }

  revalidatePath("/proyectos")
  return { id: data.id }
}

export async function registrarArchivoProyecto(
  proyectoId: string,
  categoria: string,
  storagePath: string,
  nombreArchivo: string,
  tamanoBytes: number,
  procesoId: string | null = null
): Promise<{ error?: string; id?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const categoriasValidas = ["planos", "fotos", "contratos", "otros"]
  if (!categoriasValidas.includes(categoria)) return { error: "Categoría inválida" }

  const { data, error } = await supabase
    .from("proyecto_archivos")
    .insert({
      proyecto_id: proyectoId,
      categoria,
      storage_path: storagePath,
      nombre_archivo: nombreArchivo,
      tamano_bytes: tamanoBytes,
      subido_por: user.id,
      proceso_id: procesoId || null,
    })
    .select("id")
    .single()

  if (error) {
    console.error("registrarArchivoProyecto error:", error)
    return {
      error: error.message?.includes("proceso_id")
        ? "Falta correr la migración 166 en Supabase."
        : "Error al guardar el archivo.",
    }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return { id: data.id }
}

// Mueve un archivo a otra división del presupuesto (o a "sin división").
export async function moverArchivoADivision(
  archivoId: string,
  procesoId: string | null,
  proyectoId: string
): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data, error } = await supabase
    .from("proyecto_archivos")
    .update({ proceso_id: procesoId || null })
    .eq("id", archivoId)
    .eq("proyecto_id", proyectoId)
    .select("id")

  if (error) {
    console.error("moverArchivoADivision error:", error)
    return {
      error: error.message?.includes("proceso_id")
        ? "Falta correr la migración 166 en Supabase."
        : "No se pudo mover el archivo.",
    }
  }
  if (!data || data.length === 0) return { error: "No tienes permiso para mover este archivo." }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

export async function eliminarArchivoProyecto(
  archivoId: string,
  storagePath: string,
  proyectoId: string
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol")
    .eq("id", user.id)
    .single()

  if (!perfil || perfil.rol !== "dueno") {
    return { error: "Solo el dueño puede eliminar archivos." }
  }

  const { error: storageError } = await supabase.storage.from("proyecto-archivos").remove([storagePath])
  if (storageError) {
    console.error("eliminarArchivoProyecto storage error:", storageError)
    return { error: "Error al borrar el archivo." }
  }

  const { error } = await supabase.from("proyecto_archivos").delete().eq("id", archivoId)
  if (error) {
    console.error("eliminarArchivoProyecto db error:", error)
    return { error: "Error al borrar el registro del archivo." }
  }

  revalidatePath(`/proyectos/${proyectoId}`)
  return {}
}

export async function eliminarProyecto(proyectoId: string): Promise<{ error?: string }> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  // Eliminar (archivar) un proyecto está restringido a 'dueno' -- pasa por
  // una función dedicada (eliminar_proyecto_seguro) en vez de un UPDATE
  // directo, para no tocar la política general de edición del proyecto
  // (esa sí sigue abierta a project_manager/administrador).
  const { error } = await supabase.rpc("eliminar_proyecto_seguro", { p_proyecto_id: proyectoId })

  if (error) {
    if (error.message.includes("solo_el_dueno_puede_eliminar")) {
      return { error: "Solo el dueño puede eliminar proyectos." }
    }
    return { error: error.message }
  }

  revalidatePath("/proyectos")
  return {}
}
