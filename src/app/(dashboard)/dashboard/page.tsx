/**
 * Dashboard = ficha del proyecto activo.
 * El proyecto se elige con el selector de arriba a la derecha (misma cookie
 * "proyecto activo" que usan Reporte Diario, Presupuesto, Facturas, etc.),
 * así que cambiar de proyecto aquí lo cambia en todo el sistema.
 * RLS garantiza que cada usuario solo ve los proyectos de su empresa / asignados.
 */

import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { SelectorProyectoActivo } from "@/components/layout/selector-proyecto-activo"
import { getProyectoActivoId, resolverProyectoActivo } from "@/lib/proyecto-activo"
import { FichaProyecto } from "../proyectos/[id]/ficha-proyecto"
import { NuevoProyectoBoton } from "../proyectos/nuevo-proyecto-boton"

// La lectura del permiso con IA (acción del servidor) puede tardar ~30 s.
export const maxDuration = 60

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ proyecto?: string }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data } = await supabase.from("proyectos").select("id, nombre, codigo").order("nombre")
  const proyectos = data ?? []

  const params = await searchParams
  const cookieId = await getProyectoActivoId()
  const activo = resolverProyectoActivo(proyectos, params.proyecto ?? cookieId)

  if (!activo) {
    return (
      <div className="p-6">
        <div className="max-w-xl mx-auto mt-16 text-center bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 space-y-4">
          <p className="text-sm text-slate-500">
            Todavía no tienes proyectos. Crea el primero para empezar a ver datos aquí.
          </p>
          <div className="flex justify-center">
            <NuevoProyectoBoton />
          </div>
        </div>
      </div>
    )
  }

  return (
    // key = id del proyecto: al cambiar de proyecto, React descarta TODO el estado
    // de los componentes cliente (archivos, equipo, alertas...) en vez de
    // reutilizar el del proyecto anterior.
    <FichaProyecto
      key={activo.id}
      id={activo.id}
      mostrarNuevo
      selector={<SelectorProyectoActivo proyectos={proyectos} proyectoActualId={activo.id} />}
    />
  )
}
