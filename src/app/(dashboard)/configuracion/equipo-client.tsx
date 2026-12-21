"use client"

import { useState, useTransition } from "react"
import { Pencil, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { actualizarRolUsuario, cambiarActivoUsuario, actualizarTituloUsuario, actualizarProyectosUsuario } from "./actions"

type Usuario = {
  id: string
  nombre_completo: string
  email: string
  rol: string
  activo: boolean
  titulo_colaborador?: string | null
  proyecto_id?: string | null
  proyecto_ids?: string[]
}

type ProyectoOpcion = { id: string; codigo: string; nombre: string }

const ROLES_PORTAL = ["cliente", "colaborador_externo", "subcontratista"]

const ROLES_PROTEGIDOS = ["dueno", "superadmin"]

// Roles que se pueden asignar desde este selector -- igual que en el
// formulario de invitar, superadmin nunca se otorga desde la UI. Incluye
// "cliente" solo para que el selector muestre bien su rol actual si
// aparece en esta lista -- lo normal para un cliente es desactivarlo,
// no cambiarle el rol.
const ROLES_ASIGNABLES = ["capataz", "project_manager", "administrador", "dueno", "cliente"] as const

export function EquipoLista({
  equipo,
  proyectos = [],
  perfilActualId,
  perfilActualRol,
  rolLabel,
  rolColor,
}: {
  equipo: Usuario[]
  proyectos?: ProyectoOpcion[]
  perfilActualId: string
  perfilActualRol: string
  rolLabel: Record<string, string>
  rolColor: Record<string, string>
}) {
  const puedeGestionar = ["dueno", "superadmin", "administrador"].includes(perfilActualRol)
  const [editandoId, setEditandoId] = useState<string | null>(null)

  return (
    <div className="divide-y divide-slate-50">
      {equipo.map((u) => {
        const esUnoMismo = u.id === perfilActualId
        // Un administrador no puede tocar cuentas de dueño/superadmin
        // (mismo guardado que en el server action).
        const puedeEditarEste =
          puedeGestionar &&
          !esUnoMismo &&
          !(perfilActualRol === "administrador" && ROLES_PROTEGIDOS.includes(u.rol))
        // El título que se muestra en la bitácora (ej. "GC" en vez de
        // "Dueño") es solo texto para mostrar, no un permiso -- cualquiera
        // puede editar el suyo propio, aunque no pueda gestionar su
        // propia cuenta (rol/activo) desde aquí.
        const puedeEditarFila = puedeEditarEste || esUnoMismo
        const editando = editandoId === u.id

        return (
          <div key={u.id} className="px-4 py-3 hover:bg-slate-50 transition-colors">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-slate-100 flex items-center justify-center shrink-0">
                <span className="text-sm font-semibold text-slate-600">
                  {u.nombre_completo.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-800">{u.nombre_completo}</span>
                  {!u.activo && (
                    <span className="text-xs bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">Inactivo</span>
                  )}
                  {esUnoMismo && (
                    <span className="text-xs bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded">Tú</span>
                  )}
                </div>
                <p className="text-xs text-slate-400">{u.email}</p>
                {ROLES_PORTAL.includes(u.rol) && (
                  <p className="text-xs text-slate-400">
                    {(u.proyecto_ids ?? []).length === 0
                      ? "Sin proyecto asignado"
                      : `Proyecto${(u.proyecto_ids ?? []).length === 1 ? "" : "s"}: ${(u.proyecto_ids ?? [])
                          .map((id) => proyectos.find((p) => p.id === id)?.nombre ?? "—")
                          .join(" · ")}`}
                  </p>
                )}
              </div>
              <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium shrink-0", rolColor[u.rol] ?? "bg-slate-100 text-slate-600")}>
                {rolLabel[u.rol] ?? u.rol}
              </span>
              {puedeEditarFila && (
                <button
                  onClick={() => setEditandoId(editando ? null : u.id)}
                  className="text-slate-300 hover:text-slate-700 shrink-0"
                  title="Editar cuenta"
                >
                  {editando ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                </button>
              )}
            </div>

            {editando && (
              <FilaEdicion
                usuario={u}
                proyectos={proyectos}
                rolLabel={rolLabel}
                puedeEditarRolYActivo={puedeEditarEste}
                onDone={() => setEditandoId(null)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

function FilaEdicion({
  usuario,
  proyectos,
  rolLabel,
  puedeEditarRolYActivo,
  onDone,
}: {
  usuario: Usuario
  proyectos: ProyectoOpcion[]
  rolLabel: Record<string, string>
  puedeEditarRolYActivo: boolean
  onDone: () => void
}) {
  const [rol, setRol] = useState(usuario.rol)
  const [titulo, setTitulo] = useState(usuario.titulo_colaborador ?? "")
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [tituloGuardado, setTituloGuardado] = useState(false)
  const idsIniciales = usuario.proyecto_ids ?? (usuario.proyecto_id ? [usuario.proyecto_id] : [])
  const [proyectosSel, setProyectosSel] = useState<string[]>(idsIniciales)
  const [proyectoGuardado, setProyectoGuardado] = useState(false)
  const cambioProyectos =
    proyectosSel.length !== idsIniciales.length || proyectosSel.some((id) => !idsIniciales.includes(id))

  const handleGuardarProyectos = () => {
    setError("")
    setProyectoGuardado(false)
    startTransition(async () => {
      const res = await actualizarProyectosUsuario(usuario.id, proyectosSel)
      if (res.error) setError(res.error)
      else setProyectoGuardado(true)
    })
  }

  const handleGuardarRol = () => {
    if (rol === usuario.rol) return
    setError("")
    startTransition(async () => {
      const res = await actualizarRolUsuario(usuario.id, rol)
      if (res.error) setError(res.error)
      else onDone()
    })
  }

  const handleGuardarTitulo = () => {
    if ((titulo.trim() || null) === (usuario.titulo_colaborador ?? null)) return
    setError("")
    setTituloGuardado(false)
    startTransition(async () => {
      const res = await actualizarTituloUsuario(usuario.id, titulo)
      if (res.error) setError(res.error)
      // No se cierra el panel entero (a diferencia de rol/activo) --
      // así se ve de inmediato el mensaje de "Guardado" en vez de que
      // el panel simplemente desaparezca sin confirmación visible.
      else setTituloGuardado(true)
    })
  }

  const handleToggleActivo = () => {
    const accion = usuario.activo ? "desactivar" : "reactivar"
    if (!confirm(`¿Seguro que quieres ${accion} a ${usuario.nombre_completo}?`)) return
    setError("")
    startTransition(async () => {
      const res = await cambiarActivoUsuario(usuario.id, !usuario.activo)
      if (res.error) setError(res.error)
      else onDone()
    })
  }

  return (
    <div className="mt-2.5 ml-12 flex flex-col gap-2 bg-slate-50 rounded-lg p-2.5">
      {puedeEditarRolYActivo && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={rol}
            onChange={(e) => setRol(e.target.value)}
            disabled={isPending}
            className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          >
            {ROLES_ASIGNABLES.map((r) => (
              <option key={r} value={r}>{rolLabel[r] ?? r}</option>
            ))}
          </select>
          <button
            onClick={handleGuardarRol}
            disabled={isPending || rol === usuario.rol}
            className="text-xs font-medium text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40 rounded-lg px-3 py-1.5"
          >
            Guardar rol
          </button>
          <button
            onClick={handleToggleActivo}
            disabled={isPending}
            className={cn(
              "text-xs font-medium rounded-lg px-3 py-1.5 disabled:opacity-40",
              usuario.activo
                ? "text-red-600 bg-red-50 hover:bg-red-100"
                : "text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
            )}
          >
            {usuario.activo ? "Desactivar" : "Reactivar"}
          </button>
        </div>
      )}

      {puedeEditarRolYActivo && ROLES_PORTAL.includes(usuario.rol) && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-medium text-slate-500">Proyectos a los que puede entrar</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {proyectos.map((p) => (
              <label key={p.id} className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={proyectosSel.includes(p.id)}
                  disabled={isPending}
                  onChange={(e) => {
                    setProyectoGuardado(false)
                    setProyectosSel(e.target.checked ? [...proyectosSel, p.id] : proyectosSel.filter((x) => x !== p.id))
                  }}
                />
                {p.codigo ? `${p.codigo} — ` : ""}{p.nombre}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleGuardarProyectos}
              disabled={isPending || !cambioProyectos}
              className="text-xs font-medium text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40 rounded-lg px-3 py-1.5"
            >
              Guardar proyectos
            </button>
            {proyectoGuardado && <span className="text-xs font-medium text-emerald-600">✓ Guardado</span>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={titulo}
          onChange={(e) => { setTitulo(e.target.value); setTituloGuardado(false) }}
          disabled={isPending}
          placeholder="Título en bitácora/portal (ej. GC, Arquitecto...)"
          title="Reemplaza el rol del sistema al mostrar quién escribió una nota en la Bitácora de obra y en el portal del cliente -- solo es texto para mostrar, no cambia el acceso."
          className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 flex-1 min-w-[200px]"
        />
        <button
          onClick={handleGuardarTitulo}
          disabled={isPending || (titulo.trim() || null) === (usuario.titulo_colaborador ?? null)}
          className="text-xs font-medium text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40 rounded-lg px-3 py-1.5"
        >
          Guardar título
        </button>
        {tituloGuardado && <span className="text-xs font-medium text-emerald-600">✓ Guardado</span>}
      </div>

      {error && <p className="text-[11px] text-red-600 w-full">{error}</p>}
    </div>
  )
}
