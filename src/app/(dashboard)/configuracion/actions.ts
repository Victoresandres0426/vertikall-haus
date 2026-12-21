"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

const ROLES_VALIDOS = ["capataz", "administrador", "project_manager", "dueno", "cliente", "colaborador_externo", "subcontratista"] as const
type RolValido = typeof ROLES_VALIDOS[number]

// Roles de portal: además de 'cliente', los roles de proyectistas
// (colaborador_externo -- diseñador/arquitecto) y subcontratista --
// todos requieren un proyecto asignado al invitar.
const ROLES_PORTAL = ["cliente", "colaborador_externo", "subcontratista"] as const

export async function invitarUsuario(formData: FormData): Promise<{ error?: string; token?: string; email?: string; agregado?: boolean; nombre?: string }> {
  const email = (formData.get("email") as string)?.toLowerCase().trim()
  const nombre = (formData.get("nombre") as string)?.trim()
  const rol = formData.get("rol") as string
  const proyectoId = (formData.get("proyecto_id") as string)?.trim() || null
  const tituloColaborador = (formData.get("titulo_colaborador") as string)?.trim() || null
  const subcontratistaId = (formData.get("subcontratista_id") as string)?.trim() || null

  if (!email || !nombre || !rol) return { error: "Todos los campos son requeridos" }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Email inválido" }
  if (!ROLES_VALIDOS.includes(rol as RolValido)) return { error: "Rol inválido" }
  if (ROLES_PORTAL.includes(rol as typeof ROLES_PORTAL[number]) && !proyectoId) {
    return { error: "Selecciona el proyecto al que tendrá acceso" }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  // Verificar que quien invita tiene permisos
  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("empresa_id, rol")
    .eq("id", user.id)
    .single()

  if (!perfil) return { error: "Perfil no encontrado" }
  if (!["dueno", "superadmin", "administrador"].includes(perfil.rol)) {
    return { error: "No tienes permisos para invitar usuarios" }
  }

  // Si es un rol de portal (cliente o colaborador externo), verificar
  // que el proyecto pertenezca a la misma empresa.
  if (ROLES_PORTAL.includes(rol as typeof ROLES_PORTAL[number])) {
    const { data: proyecto } = await supabase
      .from("proyectos")
      .select("id")
      .eq("id", proyectoId)
      .eq("empresa_id", perfil.empresa_id)
      .single()
    if (!proyecto) return { error: "Proyecto no válido" }
  }

  // Subcontratista: debe venir ligado a una compañía de su empresa
  if (rol === "subcontratista") {
    if (!subcontratistaId) return { error: "Selecciona la compañía subcontratista" }
    const { data: comp } = await supabase
      .from("subcontratistas")
      .select("id")
      .eq("id", subcontratistaId)
      .eq("empresa_id", perfil.empresa_id)
      .single()
    if (!comp) return { error: "Compañía subcontratista no válida" }
  }

  // Verificar que el email no esté ya registrado
  const { data: yaExiste } = await supabase
    .from("perfiles_usuario")
    .select("id, rol, nombre_completo, proyecto_id")
    .eq("email", email)
    .eq("empresa_id", perfil.empresa_id)
    .single()

  if (yaExiste) {
    // Cuenta de portal que ya existe + invitación a otro proyecto de portal:
    // no hace falta una cuenta nueva, se le agrega el proyecto a su lista.
    const esPortalExistente = ROLES_PORTAL.includes(yaExiste.rol as typeof ROLES_PORTAL[number])
    if (esPortalExistente && ROLES_PORTAL.includes(rol as typeof ROLES_PORTAL[number]) && proyectoId) {
      const { error: errPP } = await supabase.from("perfil_proyectos").upsert(
        { usuario_id: yaExiste.id, proyecto_id: proyectoId, empresa_id: perfil.empresa_id },
        { onConflict: "usuario_id,proyecto_id" }
      )
      if (errPP) {
        return { error: errPP.message.includes("perfil_proyectos") ? "Falta correr la migración 173 en Supabase." : errPP.message }
      }
      if (!yaExiste.proyecto_id) {
        await supabase.from("perfiles_usuario").update({ proyecto_id: proyectoId }).eq("id", yaExiste.id)
      }
      revalidatePath("/configuracion")
      return { agregado: true, email, nombre: yaExiste.nombre_completo as string }
    }
    return { error: "Ese correo ya tiene una cuenta en tu empresa" }
  }

  // Crear invitación (desactivar invitaciones previas del mismo email)
  await supabase
    .from("invitaciones")
    .update({ activa: false })
    .eq("email", email)
    .eq("empresa_id", perfil.empresa_id)

  const { data: invitacion, error: invErr } = await supabase
    .from("invitaciones")
    .insert({
      empresa_id: perfil.empresa_id,
      email,
      nombre_completo: nombre,
      rol,
      proyecto_id: ROLES_PORTAL.includes(rol as typeof ROLES_PORTAL[number]) ? proyectoId : null,
      titulo_colaborador: (rol === "colaborador_externo" || rol === "subcontratista") ? tituloColaborador : null,
      subcontratista_id: rol === "subcontratista" ? subcontratistaId : null,
      created_by: user.id,
    })
    .select("token")
    .single()

  if (invErr || !invitacion) return { error: "Error al crear la invitación" }

  revalidatePath("/configuracion")
  return { token: invitacion.token, email }
}

export async function enviarRespaldoAhora(): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { error } = await supabase.rpc("generar_respaldo_ahora")

  if (error) {
    if (error.message.includes("Solo el dueño")) {
      return { error: "Solo el dueño puede generar un respaldo manual." }
    }
    return { error: "Error al generar el respaldo. Revisa que el correo (Resend) esté configurado." }
  }

  return {}
}

export async function revocarInvitacion(invitacionId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { error } = await supabase
    .from("invitaciones")
    .update({ activa: false })
    .eq("id", invitacionId)

  if (error) return { error: "No se pudo revocar la invitación" }

  revalidatePath("/configuracion")
  return {}
}

// ── Gestión del equipo: cambiar rol / activar-desactivar una cuenta ──
// Mismo nivel de permiso que invitar (dueno/superadmin/administrador),
// pero con guardas extra para que un administrador no pueda tocar
// cuentas de dueño/superadmin ni ascender a nadie a esos roles --
// mismo patrón de "narrowing" ya usado en proyecto_usuarios_asignados
// (migración 053): un rol de gestión no puede auto-escalarse ni tocar
// a quien está por encima de él.
const ROLES_GESTION_EQUIPO = ["dueno", "superadmin", "administrador"] as const
const ROLES_PROTEGIDOS = ["dueno", "superadmin"] as const

async function verificarPermisoGestionEquipo(
  supabase: Awaited<ReturnType<typeof createClient>>,
  targetId: string
): Promise<{ error?: string; actorRol?: string; empresaId?: string; targetRolActual?: string }> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  if (user.id === targetId) return { error: "No puedes editar tu propia cuenta desde aquí" }

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", user.id)
    .single()

  if (!perfil || !ROLES_GESTION_EQUIPO.includes(perfil.rol as typeof ROLES_GESTION_EQUIPO[number])) {
    return { error: "No tienes permisos para gestionar el equipo" }
  }

  const { data: target } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", targetId)
    .single()

  if (!target || target.empresa_id !== perfil.empresa_id) {
    return { error: "Usuario no encontrado" }
  }

  if (
    perfil.rol === "administrador" &&
    ROLES_PROTEGIDOS.includes(target.rol as typeof ROLES_PROTEGIDOS[number])
  ) {
    return { error: "Un administrador no puede editar cuentas de dueño o superadmin" }
  }

  return { actorRol: perfil.rol, empresaId: perfil.empresa_id, targetRolActual: target.rol }
}

export async function actualizarRolUsuario(usuarioId: string, nuevoRol: string): Promise<{ error?: string }> {
  if (!ROLES_VALIDOS.includes(nuevoRol as RolValido)) return { error: "Rol inválido" }

  const supabase = await createClient()
  const check = await verificarPermisoGestionEquipo(supabase, usuarioId)
  if (check.error) return { error: check.error }

  if (
    check.actorRol === "administrador" &&
    ROLES_PROTEGIDOS.includes(nuevoRol as typeof ROLES_PROTEGIDOS[number])
  ) {
    return { error: "Un administrador no puede asignar el rol de dueño o superadmin" }
  }

  // No dejar a la empresa sin ningún dueño activo.
  if (check.targetRolActual === "dueno" && nuevoRol !== "dueno") {
    const { count } = await supabase
      .from("perfiles_usuario")
      .select("id", { count: "exact", head: true })
      .eq("empresa_id", check.empresaId)
      .eq("rol", "dueno")
      .eq("activo", true)
    if ((count ?? 0) <= 1) {
      return { error: "No puedes quitarle el rol de dueño al único dueño activo de la empresa" }
    }
  }

  const { error } = await supabase
    .from("perfiles_usuario")
    .update({ rol: nuevoRol })
    .eq("id", usuarioId)

  if (error) return { error: "No se pudo actualizar el rol" }

  revalidatePath("/configuracion")
  return {}
}

// Título mostrado en la bitácora/portal en vez del rol genérico del
// sistema (ej. "GC" en vez de "Dueño" cuando el dueño de la empresa
// actúa como General Contractor en un proyecto puntual). No es un
// permiso especial: cualquiera puede poner el suyo propio (es solo
// texto para mostrar, no cambia accesos); para poner el de otra
// persona sí hace falta ser parte de la gestión del equipo, mismo
// candado que actualizarRolUsuario.
export async function actualizarTituloUsuario(usuarioId: string, titulo: string | null): Promise<{ error?: string }> {
  const tituloLimpio = titulo?.trim() || null
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  if (user.id !== usuarioId) {
    const check = await verificarPermisoGestionEquipo(supabase, usuarioId)
    if (check.error) return { error: check.error }
  }

  // Se pide de vuelta la fila actualizada (.select().single()) en vez
  // de solo mirar `error` -- si el UPDATE no encuentra ninguna fila que
  // cumpla la política de RLS, Postgrest no lanza error, simplemente
  // actualiza 0 filas ("éxito" silencioso). Sin este chequeo, un candado
  // de permisos mal calzado se vería igual que un guardado exitoso.
  const { data, error } = await supabase
    .from("perfiles_usuario")
    .update({ titulo_colaborador: tituloLimpio })
    .eq("id", usuarioId)
    .select("id")
    .single()

  if (error || !data) return { error: "No se pudo actualizar el título (sin permiso o cuenta no encontrada)." }

  revalidatePath("/configuracion")
  revalidatePath("/bitacora")
  return {}
}

export async function cambiarActivoUsuario(usuarioId: string, activo: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const check = await verificarPermisoGestionEquipo(supabase, usuarioId)
  if (check.error) return { error: check.error }

  if (!activo && check.targetRolActual === "dueno") {
    const { count } = await supabase
      .from("perfiles_usuario")
      .select("id", { count: "exact", head: true })
      .eq("empresa_id", check.empresaId)
      .eq("rol", "dueno")
      .eq("activo", true)
    if ((count ?? 0) <= 1) {
      return { error: "No puedes desactivar al único dueño activo de la empresa" }
    }
  }

  const { error } = await supabase
    .from("perfiles_usuario")
    .update({ activo })
    .eq("id", usuarioId)

  if (error) return { error: "No se pudo actualizar la cuenta" }

  revalidatePath("/configuracion")
  return {}
}

// Datos de pago de la empresa (wire/ACH + enlace opcional) -- migración 147.
export async function guardarDatosPago(datos: Record<string, string>): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const permitidos = ["beneficiario", "banco", "tipo_cuenta", "routing", "cuenta", "swift", "zelle", "direccion_banco", "notas_es", "notas_en", "link_url", "link_etiqueta"]
  const limpio: Record<string, string> = {}
  for (const k of permitidos) {
    const v = (datos[k] ?? "").trim()
    if (v) limpio[k] = v
  }
  if (limpio.link_url && !/^https:\/\//i.test(limpio.link_url)) {
    return { error: "El enlace de pago debe empezar con https://" }
  }

  const { error } = await supabase.rpc("guardar_datos_pago", { p_datos: limpio })
  if (error) {
    console.error("guardarDatosPago error:", error)
    if (error.message?.includes("sin_permisos")) return { error: "No tienes permisos para editar los datos de pago" }
    return { error: "No se pudo guardar. ¿Corriste la migración 147?" }
  }

  revalidatePath("/configuracion")
  return {}
}

// Define TODOS los proyectos a los que una cuenta del portal (cliente, colaborador
// externo o subcontratista) puede entrar. La cuenta ve uno a la vez (el "proyecto
// actual") y cambia entre ellos desde el portal; aquí se conserva el actual si
// sigue en la lista, o se pasa al primero.
export async function actualizarProyectosUsuario(usuarioId: string, proyectoIds: string[]): Promise<{ error?: string }> {
  const supabase = await createClient()
  const check = await verificarPermisoGestionEquipo(supabase, usuarioId)
  if (check.error) return { error: check.error }

  if (!ROLES_PORTAL.includes((check.targetRolActual ?? "") as typeof ROLES_PORTAL[number])) {
    return { error: "Los proyectos solo se asignan a clientes, colaboradores externos y subcontratistas" }
  }

  const ids = Array.from(new Set(proyectoIds))
  if (ids.length > 0) {
    const { data: validos } = await supabase
      .from("proyectos")
      .select("id")
      .in("id", ids)
      .eq("empresa_id", check.empresaId!)
    if ((validos ?? []).length !== ids.length) return { error: "Algún proyecto no es válido" }
  }

  const { data: actual } = await supabase.from("perfiles_usuario").select("proyecto_id").eq("id", usuarioId).single()
  const nuevoActual = actual?.proyecto_id && ids.includes(actual.proyecto_id) ? actual.proyecto_id : (ids[0] ?? null)

  const { error: errDel } = await supabase.from("perfil_proyectos").delete().eq("usuario_id", usuarioId)
  if (errDel) {
    return { error: errDel.message.includes("perfil_proyectos") ? "Falta correr la migración 173 en Supabase." : errDel.message }
  }
  if (ids.length > 0) {
    const { error: errIns } = await supabase
      .from("perfil_proyectos")
      .insert(ids.map((proyecto_id) => ({ usuario_id: usuarioId, proyecto_id, empresa_id: check.empresaId! })))
    if (errIns) return { error: errIns.message }
  }

  const { data, error } = await supabase
    .from("perfiles_usuario")
    .update({ proyecto_id: nuevoActual })
    .eq("id", usuarioId)
    .select("id")
    .single()
  if (error || !data) return { error: "No se pudo actualizar la cuenta (sin permiso o cuenta no encontrada)." }

  revalidatePath("/configuracion")
  return {}
}
