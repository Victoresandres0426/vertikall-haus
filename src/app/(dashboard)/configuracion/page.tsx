import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { Header } from "@/components/layout/header"
import { Building2, Users, Settings, Bell, Shield, UserPlus } from "lucide-react"
import { cn } from "@/lib/utils"
import { InvitarUsuarioButton, InvitacionesPendientes } from "./invitar-client"
import { EquipoLista } from "./equipo-client"
import { RespaldoButton } from "./respaldo-client"
import { DatosPagoForm } from "./datos-pago-client"
import type { DatosPago } from "@/components/pagos/datos-pago"
import { DatabaseBackup } from "lucide-react"

type Empresa = {
  id: string
  nombre: string
  rfc_tax_id: string | null
  logo_url: string | null
  jurisdiccion: string
  configuracion: Record<string, unknown>
}

type Perfil = {
  id: string
  nombre_completo: string
  email: string
  rol: string
  activo: boolean
  configuracion_notificaciones: { email: boolean; push: boolean }
}

// Tipo aparte del perfil propio (Perfil, arriba) -- la fila de un
// miembro del equipo en la lista no trae configuracion_notificaciones
// (no se selecciona esa columna para todo el equipo, sería un dato
// privado de cada quien) pero sí trae titulo_colaborador.
type MiembroEquipo = {
  id: string
  nombre_completo: string
  email: string
  rol: string
  activo: boolean
  titulo_colaborador: string | null
  proyecto_id: string | null
  proyecto_ids?: string[]
}

type Invitacion = {
  id: string
  email: string
  nombre_completo: string
  rol: string
  created_at: string
  expires_at: string
  used_at: string | null
  activa: boolean
}

async function getData() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("id, nombre_completo, email, rol, activo, configuracion_notificaciones, empresa_id")
    .eq("id", user.id)
    .single()

  if (!perfil) redirect("/login")

  const { data: empresa } = await supabase
    .from("empresas")
    .select("id, nombre, rfc_tax_id, logo_url, jurisdiccion, configuracion")
    .eq("id", perfil.empresa_id)
    .single()

  const { data: equipo } = await supabase
    .from("perfiles_usuario")
    .select("id, nombre_completo, email, rol, activo, titulo_colaborador, proyecto_id")
    .eq("empresa_id", perfil.empresa_id)
    .order("rol")
    .order("nombre_completo")

  // Proyectos a los que cada cuenta de portal puede entrar (migración 173).
  const proyectosPorUsuario = new Map<string, string[]>()
  try {
    const { data: pp, error: errPP } = await supabase
      .from("perfil_proyectos")
      .select("usuario_id, proyecto_id")
      .eq("empresa_id", perfil.empresa_id)
    if (!errPP) {
      for (const r of (pp ?? []) as { usuario_id: string; proyecto_id: string }[]) {
        proyectosPorUsuario.set(r.usuario_id, [...(proyectosPorUsuario.get(r.usuario_id) ?? []), r.proyecto_id])
      }
    }
  } catch { /* migración 173 sin correr */ }
  const equipoConProyectos = ((equipo ?? []) as MiembroEquipo[]).map((u) => {
    const ids = proyectosPorUsuario.get(u.id) ?? (u.proyecto_id ? [u.proyecto_id] : [])
    return { ...u, proyecto_ids: u.proyecto_id && !ids.includes(u.proyecto_id) ? [u.proyecto_id, ...ids] : ids }
  })

  const { data: invitaciones } = await supabase
    .from("invitaciones")
    .select("id, email, nombre_completo, rol, created_at, expires_at, used_at, activa")
    .eq("empresa_id", perfil.empresa_id)
    .order("created_at", { ascending: false })
    .limit(20)

  const { data: proyectos } = await supabase
    .from("proyectos")
    .select("id, codigo, nombre")
    .eq("empresa_id", perfil.empresa_id)
    .eq("activo", true)
    .order("codigo")

  // Compañías subcontratistas (para ligar la cuenta de portal al invitar)
  let subcontratistas: { id: string; nombre_compania: string }[] = []
  try {
    const { data: subs } = await supabase
      .from("subcontratistas")
      .select("id, nombre_compania")
      .eq("empresa_id", perfil.empresa_id)
      .eq("activo", true)
      .order("nombre_compania")
    subcontratistas = (subs ?? []) as { id: string; nombre_compania: string }[]
  } catch { /* migración 152 no aplicada */ }

  return {
    empresa: empresa as Empresa,
    perfil: perfil as Perfil & { empresa_id: string },
    equipo: equipoConProyectos,
    invitaciones: (invitaciones ?? []) as Invitacion[],
    proyectos: (proyectos ?? []) as { id: string; codigo: string; nombre: string }[],
    subcontratistas,
  }
}

const rolLabel: Record<string, string> = {
  superadmin: "Super Admin",
  dueno: "Dueño",
  project_manager: "Project Manager",
  administrador: "Administrador",
  capataz: "Capataz",
  cliente: "Cliente",
}

const rolColor: Record<string, string> = {
  superadmin: "bg-purple-100 text-purple-700",
  dueno: "bg-slate-900 text-white",
  project_manager: "bg-blue-100 text-blue-700",
  administrador: "bg-emerald-100 text-emerald-700",
  capataz: "bg-amber-100 text-amber-700",
  cliente: "bg-sky-100 text-sky-700",
}

// ── Configuración de la empresa en forma legible (solo lectura) ─────────
const ETIQUETAS: Record<string, string> = {
  alerta_amarilla_pct: "Alerta amarilla por atraso",
  alerta_roja_pct: "Alerta roja por atraso",
  escalamiento_dueno_pct: "Sobrecosto que se escala al dueño",
  lead_time_material_local_dias: "Entrega de material local",
  lead_time_material_especial_dias: "Entrega de material especial",
  cronograma: "Cronograma",
  finanzas: "Finanzas",
  productividad: "Productividad",
  calidad: "Calidad",
  logistica: "Logística",
  gestion: "Gestión",
  jurisdiccion: "Jurisdicción",
  periodo_default: "Periodo de nómina",
  overtime_multiplicador: "Pago de hora extra",
  horas_jornada: "Horas por jornada",
}

function valorLegible(key: string, v: unknown): string {
  if (typeof v === "number") {
    if (key.endsWith("_pct")) return `${v}%`
    if (key.endsWith("_dias")) return `${v} ${v === 1 ? "día" : "días"}`
    if (key === "overtime_multiplicador") return `${v}× el valor de la hora`
    if (key === "horas_jornada") return `${v} h`
  }
  if (typeof v === "string") return v.charAt(0).toUpperCase() + v.slice(1)
  return String(v)
}

function ConfigEmpresa({ config }: { config: Record<string, unknown> }) {
  const umbrales = (config.umbrales ?? null) as Record<string, number> | null
  const pesos = (config.iidp_pesos ?? null) as Record<string, number> | null
  const nomina = (config.nomina ?? null) as Record<string, unknown> | null
  if (!umbrales && !pesos && !nomina) return null

  const Fila = ({ k, v }: { k: string; v: string }) => (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="text-slate-500">{ETIQUETAS[k] ?? k.replace(/_/g, " ")}</span>
      <span className="font-medium text-slate-800">{v}</span>
    </div>
  )

  return (
    <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-4">
      {umbrales && (
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Umbrales y plazos</p>
          <div className="divide-y divide-slate-100">
            {Object.entries(umbrales).map(([k, v]) => <Fila key={k} k={k} v={valorLegible(k, v)} />)}
          </div>
        </div>
      )}
      {pesos && (
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Pesos del índice IIDP</p>
          <div className="divide-y divide-slate-100">
            {Object.entries(pesos)
              .sort((a, b) => Number(b[1]) - Number(a[1]))
              .map(([k, v]) => <Fila key={k} k={k} v={`${Math.round(Number(v) * 100)}%`} />)}
          </div>
        </div>
      )}
      {nomina && (
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Nómina</p>
          <div className="divide-y divide-slate-100">
            {Object.entries(nomina).map(([k, v]) => <Fila key={k} k={k} v={valorLegible(k, v)} />)}
          </div>
        </div>
      )}
    </div>
  )
}

export default async function ConfiguracionPage() {
  const { empresa, perfil, equipo, invitaciones, proyectos, subcontratistas } = await getData()
  const puedeInvitar = ["dueno", "superadmin", "administrador"].includes(perfil.rol)
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://vertikall-haus.vercel.app"

  return (
    <div>
      <Header
        titulo="Configuración"
        subtitulo={`${empresa?.nombre ?? "—"} · ${equipo.length} usuario${equipo.length !== 1 ? "s" : ""}`}
      />

      <div className="p-6 space-y-6 max-w-3xl">
        {/* ── Mi perfil ── */}
        <section>
          <div className="flex items-center gap-2 mb-3">
            <Shield className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-700">Mi perfil</h2>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-start gap-4">
              <div className="h-14 w-14 rounded-full bg-slate-900 flex items-center justify-center shrink-0">
                <span className="text-white text-lg font-bold">
                  {perfil.nombre_completo.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <h3 className="text-base font-semibold text-slate-900">{perfil.nombre_completo}</h3>
                  <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", rolColor[perfil.rol] ?? "bg-slate-100 text-slate-600")}>
                    {rolLabel[perfil.rol] ?? perfil.rol}
                  </span>
                </div>
                <p className="text-sm text-slate-500">{perfil.email}</p>
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Bell className="h-3 w-3" /> Notificaciones email
                </p>
                <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium",
                  perfil.configuracion_notificaciones?.email ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                  {perfil.configuracion_notificaciones?.email ? "Activas" : "Desactivadas"}
                </span>
              </div>
              <div>
                <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Bell className="h-3 w-3" /> Notificaciones push
                </p>
                <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium",
                  perfil.configuracion_notificaciones?.push ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                  {perfil.configuracion_notificaciones?.push ? "Activas" : "Desactivadas"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ── Empresa ── */}
        {empresa && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Building2 className="h-4 w-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-700">Empresa</h2>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-4">
                {empresa.logo_url ? (
                  <img src={empresa.logo_url} alt={empresa.nombre} className="h-12 w-12 rounded-lg object-contain" />
                ) : (
                  <div className="h-12 w-12 rounded-lg bg-slate-100 flex items-center justify-center">
                    <Building2 className="h-6 w-6 text-slate-400" />
                  </div>
                )}
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{empresa.nombre}</h3>
                  {empresa.rfc_tax_id && (
                    <p className="text-sm text-slate-500">RFC: {empresa.rfc_tax_id}</p>
                  )}
                  <p className="text-xs text-slate-400">Jurisdicción: {empresa.jurisdiccion}</p>
                </div>
              </div>

              {/* Configuración / umbrales */}
              {puedeInvitar && <ConfigEmpresa config={empresa.configuracion ?? {}} />}

              <p className="text-xs text-slate-400 italic">
                Para modificar datos de la empresa, contacta a soporte o usa la API de administración.
              </p>
            </div>
          </section>
        )}

        {/* ── Datos de pago (portal del cliente) ── */}
        {["dueno", "superadmin", "administrador"].includes(perfil.rol) && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Building2 className="h-4 w-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-700">Datos de pago para clientes</h2>
            </div>
            <DatosPagoForm
              inicial={((empresa?.configuracion as Record<string, unknown> | undefined)?.datos_pago ?? {}) as DatosPago}
              puedeEditar
            />
          </section>
        )}

        {/* ── Equipo (solo dueño / administración) ── */}
        {puedeInvitar && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <Users className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-700">Equipo</h2>
            <span className="text-xs text-slate-400">· {equipo.length} usuarios</span>
            <div className="ml-auto">
              <InvitarUsuarioButton appUrl={appUrl} puedeInvitar={puedeInvitar} proyectos={proyectos} subcontratistas={subcontratistas} />
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <EquipoLista
              equipo={equipo}
              proyectos={proyectos}
              perfilActualId={perfil.id}
              perfilActualRol={perfil.rol}
              rolLabel={rolLabel}
              rolColor={rolColor}
            />
          </div>

          {/* Invitaciones */}
          {puedeInvitar && invitaciones.length > 0 && (
            <div className="mt-4">
              <InvitacionesPendientes invitaciones={invitaciones} />
            </div>
          )}
        </section>
        )}

        {/* ── Respaldo de datos ── */}
        {["dueno", "superadmin"].includes(perfil.rol) && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <DatabaseBackup className="h-4 w-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-700">Respaldo de datos</h2>
            </div>
            <RespaldoButton destino="oficial@vertikallhaus.net" />
          </section>
        )}

        {/* ── Sobre el sistema ── */}
        <section>
          <div className="flex items-center gap-2 mb-3">
            <Settings className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-700">Sobre Vertikall Haus</h2>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="grid grid-cols-2 gap-4 text-sm">
              {[
                { label: "Versión", val: "0.1.0 Beta" },
                { label: "Base de datos", val: "Supabase (PostgreSQL)" },
                { label: "Hosting", val: "Vercel" },
                { label: "Soporte", val: "contacto@vertikallhaus.mx" },
              ].map((item) => (
                <div key={item.label}>
                  <p className="text-xs text-slate-400">{item.label}</p>
                  <p className="text-sm font-medium text-slate-700">{item.val}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
