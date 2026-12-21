import { PortalHeader } from "../portal-header"
import { SinProyecto } from "../sin-proyecto"
import { cargarSesionCliente, obtenerProyectoCliente, formatoFecha, t } from "../_shared"

type Insp = {
  id: string; etapa: string; etapa_orden: number; area: string; codigo: string; nombre: string
  estado: "pendiente" | "solicitada" | "aprobada" | "rechazada" | "no_aplica"
  fecha_solicitud: string | null; fecha_inspeccion: string | null
}
type Permiso = { jurisdiccion: string; numero_permiso: string; direccion: string | null; fecha_emision: string | null }

// Solo lectura para cliente, colaborador y subcontratista: lista de
// inspecciones del permiso y en qué estado está cada una.
export default async function InspeccionesPortalPage() {
  const { supabase, perfil } = await cargarSesionCliente()
  const proyecto = await obtenerProyectoCliente(supabase)
  const en = proyecto?.idioma_cliente === "en"
  const tf = t[en ? "en" : "es"]
  if (!proyecto) return <SinProyecto mensaje={tf.cuentaSinProyecto} contacto={tf.contactaContacto} />

  let permiso: Permiso | null = null
  let lista: Insp[] = []
  try {
    const { data } = await supabase.rpc("portal_ver_inspecciones")
    const d = data as { permiso: Permiso | null; inspecciones: Insp[] } | null
    permiso = d?.permiso ?? null
    lista = d?.inspecciones ?? []
  } catch (e) {
    console.error("portal_ver_inspecciones falló (¿falta la migración 177?):", e)
  }

  const ESTADO: Record<string, { label: string; cls: string }> = {
    pendiente: { label: en ? "Pending" : "Pendiente", cls: "bg-slate-100 text-slate-600" },
    solicitada: { label: en ? "Requested" : "Solicitada", cls: "bg-blue-100 text-blue-700" },
    aprobada: { label: en ? "Passed" : "Aprobada", cls: "bg-emerald-100 text-emerald-700" },
    rechazada: { label: en ? "Failed · to repeat" : "Rechazada · repetir", cls: "bg-red-100 text-red-700" },
  }

  const aprobadas = lista.filter((i) => i.estado === "aprobada").length
  const etapas = Array.from(new Map(lista.map((i) => [i.etapa_orden, i.etapa])).entries()).sort((a, b) => a[0] - b[0])

  return (
    <div className="min-h-screen bg-[#F7F9FC]">
      <PortalHeader
        proyectoNombre={proyecto.nombre}
        idioma={en ? "en" : "es"}
        nombreCompleto={perfil.nombre_completo}
        seccion={en ? "Inspections" : "Inspecciones"}
        labelVolver={tf.volver}
      />
      <main className="max-w-4xl mx-auto px-6 py-8 space-y-4">
        {!permiso || lista.length === 0 ? (
          <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">
            {en ? "No inspections have been loaded for this project yet." : "Aún no hay inspecciones cargadas para este proyecto."}
          </p>
        ) : (
          <>
            <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-400">{permiso.jurisdiccion} · Permit #</p>
                <p className="text-lg font-bold text-slate-900">{permiso.numero_permiso}</p>
                {permiso.direccion && <p className="text-xs text-slate-500 mt-0.5">{permiso.direccion}</p>}
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-slate-800">{aprobadas}/{lista.length}</p>
                <p className="text-xs text-slate-400">{en ? "inspections passed" : "inspecciones aprobadas"}</p>
              </div>
            </section>

            {etapas.map(([orden, etapa]) => (
              <section key={orden} className="bg-white border border-slate-200 rounded-2xl p-4">
                <h2 className="text-sm font-semibold text-slate-700 mb-2">{etapa}</h2>
                <ul className="divide-y divide-slate-100">
                  {lista.filter((i) => i.etapa_orden === orden).map((i) => {
                    const e = ESTADO[i.estado] ?? ESTADO.pendiente
                    const fecha = i.fecha_inspeccion ?? i.fecha_solicitud
                    return (
                      <li key={i.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800">
                            <span className="font-mono text-xs bg-slate-100 rounded px-1.5 py-0.5 mr-2">{i.codigo}</span>
                            {i.nombre}
                          </p>
                          <p className="text-xs text-slate-400">
                            {i.area}
                            {fecha && ` · ${i.fecha_inspeccion ? (en ? "Inspected" : "Inspección") : (en ? "Requested" : "Solicitada")} ${formatoFecha(fecha, en)}`}
                          </p>
                        </div>
                        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${e.cls}`}>{e.label}</span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
      </main>
    </div>
  )
}
