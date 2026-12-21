import { FolderOpen } from "lucide-react"
import { PortalHeader } from "../portal-header"
import { SinProyecto } from "../sin-proyecto"
import { GaleriaFotos } from "../galeria-fotos"
import { SubirFotosForm } from "./subir-fotos-form"
import { cargarSesionCliente, obtenerProyectoCliente, marcarVistoSeccion, type Foto, t } from "../_shared"

export default async function FotosClientePage() {
  const { supabase, perfil, esSubcontratista } = await cargarSesionCliente()
  const proyecto = await obtenerProyectoCliente(supabase)

  const facturaEnIngles = proyecto?.idioma_cliente === "en"
  const tf = t[facturaEnIngles ? "en" : "es"]

  if (!proyecto) {
    return <SinProyecto mensaje={tf.cuentaSinProyecto} contacto={tf.contactaContacto} />
  }

  await marcarVistoSeccion(supabase, "fotos")

  let fotos: Foto[] = []
  try {
    const { data } = await supabase.rpc("cliente_ver_fotos")
    fotos = (data ?? []) as Foto[]
  } catch (e) {
    console.error("cliente_ver_fotos falló:", e)
  }

  let divisiones: { id: string; codigo: string | null; nombre: string; nombre_en: string }[] = []
  if (esSubcontratista) {
    try {
      const { data } = await supabase.rpc("portal_divisiones")
      divisiones = (data ?? []) as typeof divisiones
    } catch (e) {
      console.error("portal_divisiones falló (¿falta la migración 172?):", e)
    }
  }

  if (fotos.length > 0) {
    try {
      await Promise.all(
        fotos.map(async (foto) => {
          const esVid = /\.(mp4|mov|m4v|webm|3gp)$/i.test(foto.nombre_archivo)
          const [{ data: firmada }, { data: mini }] = await Promise.all([
            supabase.storage.from("proyecto-archivos").createSignedUrl(foto.storage_path, 3600),
            esVid
              ? Promise.resolve({ data: null })
              : supabase.storage.from("proyecto-archivos").createSignedUrl(foto.storage_path, 3600, { transform: { width: 300, height: 300, resize: "cover", quality: 50 } }),
          ])
          if (firmada?.signedUrl) foto.url = firmada.signedUrl
          if (mini?.signedUrl) foto.thumb = mini.signedUrl
        })
      )
    } catch (e) {
      console.error("Firmar URLs de fotos del proyecto falló:", e)
    }
  }

  // Agrupa por división (carpeta); las fotos sin división van al final.
  const sinDivision = facturaEnIngles ? "No folder" : "Sin carpeta"
  const mapa = new Map<string, { clave: string; nombre: string | null; orden: number; fotos: Foto[] }>()
  for (const f of fotos) {
    const clave = f.proceso_id ?? "_sin"
    if (!mapa.has(clave)) {
      mapa.set(clave, {
        clave,
        nombre: f.proceso_id ? ((facturaEnIngles ? f.proceso_en : f.proceso) ?? f.proceso ?? null) : null,
        orden: f.proceso_id ? (f.proceso_orden ?? 0) : Number.MAX_SAFE_INTEGER,
        fotos: [],
      })
    }
    mapa.get(clave)!.fotos.push(f)
  }
  const grupos = Array.from(mapa.values()).sort((a, b) => a.orden - b.orden)

  return (
    <div className="min-h-screen bg-[#F7F9FC]">
      <PortalHeader
        proyectoNombre={proyecto.nombre}
        idioma={facturaEnIngles ? "en" : "es"}
        nombreCompleto={perfil.nombre_completo}
        seccion={tf.fotosDelProyecto}
        labelVolver={tf.volver}
      />

      <main className="max-w-4xl mx-auto px-6 py-8">
        {esSubcontratista && <SubirFotosForm proyectoId={proyecto.id} en={facturaEnIngles} divisiones={divisiones} />}
        {fotos.length === 0 ? (
          <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">{tf.sinFotos}</p>
        ) : (
          <div className="space-y-4">
            {grupos.map((g) => (
              <div key={g.clave} className="bg-white border border-slate-200 rounded-2xl p-4">
                {(grupos.length > 1 || g.nombre) && (
                  <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
                    <FolderOpen className="h-4 w-4 text-slate-400" />
                    {g.nombre ?? sinDivision}
                    <span className="text-xs font-normal text-slate-400">· {g.fotos.length}</span>
                  </h2>
                )}
                <GaleriaFotos
                  fotos={g.fotos.filter((f) => f.url).map((f) => ({ url: f.url!, alt: f.nombre_archivo, thumb: f.thumb,
                    detalle: `${facturaEnIngles ? "Uploaded by" : "Subida por"} ${f.subido_por_nombre ?? "—"} · ${new Date(f.created_at).toLocaleString(facturaEnIngles ? "en-US" : "es-MX", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}`,
                  }))}
                  columnas="grid-cols-2 sm:grid-cols-4"
                  labelVolver={tf.volver}
                />
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
