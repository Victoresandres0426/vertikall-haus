"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import {
  Ruler, Camera, FileText, Folder, Upload, Download,
  Trash2, File as FileIcon, Loader2, Share2, Play, X, ChevronLeft, ChevronRight,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { registrarArchivoProyecto, eliminarArchivoProyecto, moverArchivoADivision } from "../actions"
import { cn } from "@/lib/utils"

export type ArchivoProyecto = {
  id: string
  categoria: string
  nombre_archivo: string
  storage_path: string
  tamano_bytes: number | null
  subido_por: string | null
  subido_por_nombre: string | null
  created_at: string
  proceso_id?: string | null
}

export type DivisionArchivo = { id: string; codigo: string; nombre: string }

const CATEGORIAS = [
  { key: "planos", label: "Planos", icon: Ruler },
  { key: "fotos", label: "Fotos", icon: Camera },
  { key: "contratos", label: "Contratos", icon: FileText },
  { key: "otros", label: "Otros", icon: Folder },
] as const

const esVideo = (nombre: string) => /\.(mp4|mov|m4v|webm|3gp)$/i.test(nombre)
const POR_PAGINA = 24

function formatBytes(bytes: number | null) {
  if (!bytes) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function ArchivosProyecto({
  proyectoId,
  archivosIniciales,
  divisiones = [],
  usuarioId,
  esDueno,
}: {
  proyectoId: string
  archivosIniciales: ArchivoProyecto[]
  divisiones?: DivisionArchivo[]
  usuarioId: string | null
  esDueno: boolean
}) {
  const [categoriaActiva, setCategoriaActiva] = useState<(typeof CATEGORIAS)[number]["key"]>("fotos")
  const [archivos, setArchivos] = useState(archivosIniciales)
  const [subiendo, setSubiendo] = useState(false)
  const [descargando, setDescargando] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [aviso, setAviso] = useState("")
  const [compartiendo, setCompartiendo] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Vista en miniatura (solo Fotos): miniaturas firmadas, visor y paginado.
  const [miniaturas, setMiniaturas] = useState<Record<string, string>>({})
  const [visibles, setVisibles] = useState(POR_PAGINA)
  const [visor, setVisor] = useState<number | null>(null)
  const [urlVisor, setUrlVisor] = useState<string | null>(null)

  // Subcarpetas por división del presupuesto: solo en Planos y Fotos.
  const [divisionSubida, setDivisionSubida] = useState("")
  const [filtroDivision, setFiltroDivision] = useState<string>("todas") // "todas" | "sin" | id
  const conDivisiones = (categoriaActiva === "planos" || categoriaActiva === "fotos") && divisiones.length > 0

  const archivosCategoria = archivos.filter((a) => a.categoria === categoriaActiva)
  const cuentaPorDivision = (id: string | null) => archivosCategoria.filter((a) => (a.proceso_id ?? null) === id).length
  const archivosVisibles = !conDivisiones || filtroDivision === "todas"
    ? archivosCategoria
    : archivosCategoria.filter((a) => (filtroDivision === "sin" ? !a.proceso_id : a.proceso_id === filtroDivision))
  const nombreDivision = (id: string | null | undefined) => {
    const d = divisiones.find((x) => x.id === id)
    return d ? `${d.codigo ? d.codigo + " — " : ""}${d.nombre}` : "Sin división"
  }

  const vistaMiniaturas = categoriaActiva === "fotos"
  const fotosPagina = vistaMiniaturas ? archivosVisibles.slice(0, visibles) : []

  useEffect(() => { setVisibles(POR_PAGINA); setVisor(null) }, [categoriaActiva, filtroDivision])

  // Firma (en lote) las miniaturas de la página actual. Se pide una versión
  // reducida; si el plan de Supabase no incluye transformación de imágenes,
  // el <img> cae a la imagen original (ver onError más abajo).
  useEffect(() => {
    if (!vistaMiniaturas) return
    const pendientes = fotosPagina.filter((f) => !esVideo(f.nombre_archivo) && !miniaturas[f.id])
    if (pendientes.length === 0) return
    let cancelado = false
    ;(async () => {
      const supabase = createClient()
      const pares = await Promise.all(
        pendientes.map(async (f) => {
          const { data } = await supabase.storage
            .from("proyecto-archivos")
            .createSignedUrl(f.storage_path, 3600, { transform: { width: 300, height: 300, resize: "cover", quality: 50 } })
          return [f.id, data?.signedUrl ?? ""] as const
        })
      )
      if (cancelado) return
      setMiniaturas((prev) => {
        const sig = { ...prev }
        for (const [id, url] of pares) if (url) sig[id] = url
        return sig
      })
    })()
    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vistaMiniaturas, fotosPagina.map((f) => f.id).join(",")])

  // Cuando falla la miniatura (sin transformación disponible), usa la original.
  const usarOriginal = async (f: ArchivoProyecto) => {
    const supabase = createClient()
    const { data } = await supabase.storage.from("proyecto-archivos").createSignedUrl(f.storage_path, 3600)
    if (data?.signedUrl) setMiniaturas((prev) => ({ ...prev, [f.id]: data.signedUrl }))
  }

  // Visor: firma la imagen/video completo del elemento abierto.
  useEffect(() => {
    if (visor === null) { setUrlVisor(null); return }
    const f = fotosPagina[visor]
    if (!f) return
    let cancelado = false
    setUrlVisor(null)
    createClient().storage.from("proyecto-archivos").createSignedUrl(f.storage_path, 3600).then(({ data }) => {
      if (!cancelado) setUrlVisor(data?.signedUrl ?? null)
    })
    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visor])

  useEffect(() => {
    if (visor === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVisor(null)
      if (e.key === "ArrowRight") setVisor((v) => (v !== null && v < fotosPagina.length - 1 ? v + 1 : v))
      if (e.key === "ArrowLeft") setVisor((v) => (v !== null && v > 0 ? v - 1 : v))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [visor, fotosPagina.length])

  const handleMover = (archivo: ArchivoProyecto, procesoId: string) => {
    startTransition(async () => {
      const res = await moverArchivoADivision(archivo.id, procesoId || null, proyectoId)
      if (res.error) setError(res.error)
      else setArchivos((prev) => prev.map((a) => (a.id === archivo.id ? { ...a, proceso_id: procesoId || null } : a)))
    })
  }

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setError("")
    setSubiendo(true)

    const supabase = createClient()

    for (const file of Array.from(files)) {
      const nombreLimpio = file.name.replace(/[^a-zA-Z0-9._-]/g, "_")
      const path = `${proyectoId}/${categoriaActiva}/${Date.now()}_${nombreLimpio}`

      const { error: uploadError } = await supabase.storage
        .from("proyecto-archivos")
        .upload(path, file)

      if (uploadError) {
        setError(`Error subiendo ${file.name}: ${uploadError.message}`)
        continue
      }

      const procesoSel = conDivisiones && divisionSubida ? divisionSubida : null
      const result = await registrarArchivoProyecto(proyectoId, categoriaActiva, path, file.name, file.size, procesoSel)
      if (result.error) {
        setError(result.error)
        continue
      }
      if (result.id) {
        setArchivos((prev) => [
          {
            id: result.id!,
            categoria: categoriaActiva,
            nombre_archivo: file.name,
            storage_path: path,
            tamano_bytes: file.size,
            subido_por: usuarioId,
            subido_por_nombre: "Tú",
            created_at: new Date().toISOString(),
            proceso_id: procesoSel,
          },
          ...prev,
        ])
      }
    }

    setSubiendo(false)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const handleDescargar = async (archivo: ArchivoProyecto) => {
    setDescargando(archivo.id)
    const supabase = createClient()
    const { data, error: urlError } = await supabase.storage
      .from("proyecto-archivos")
      .createSignedUrl(archivo.storage_path, 60)
    setDescargando(null)
    if (urlError || !data) {
      setError("No se pudo generar el link de descarga.")
      return
    }
    window.open(data.signedUrl, "_blank")
  }

  // Comparte el ARCHIVO en sí (no un enlace) con el menú nativo del
  // dispositivo (WhatsApp, correo, AirDrop, etc.). Si el navegador no
  // permite compartir archivos, lo descarga para adjuntarlo a mano.
  const handleCompartir = async (archivo: ArchivoProyecto) => {
    setError("")
    setAviso("")
    setCompartiendo(archivo.id)
    try {
      const supabase = createClient()
      const { data, error: urlError } = await supabase.storage
        .from("proyecto-archivos")
        .createSignedUrl(archivo.storage_path, 300)
      if (urlError || !data) throw new Error("url")
      const resp = await fetch(data.signedUrl)
      if (!resp.ok) throw new Error("descarga")
      const blob = await resp.blob()
      const file = new File([blob], archivo.nombre_archivo, { type: blob.type || "application/octet-stream" })

      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: archivo.nombre_archivo })
          return
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") return // canceló
          // otro error: se cae a la descarga
        }
      }
      const a = document.createElement("a")
      a.href = URL.createObjectURL(file)
      a.download = archivo.nombre_archivo
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      setAviso("Este navegador no permite compartir archivos directamente; se descargó para que lo adjuntes.")
    } catch {
      setError("No se pudo preparar el archivo para compartir.")
    } finally {
      setCompartiendo(null)
    }
  }

  const handleEliminar = (archivo: ArchivoProyecto) => {
    if (!confirm(`¿Eliminar "${archivo.nombre_archivo}"?`)) return
    startTransition(async () => {
      const result = await eliminarArchivoProyecto(archivo.id, archivo.storage_path, proyectoId)
      if (result.error) setError(result.error)
      else setArchivos((prev) => prev.filter((a) => a.id !== archivo.id))
    })
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-slate-900">Archivos del proyecto</h3>
      </div>

      <div className="flex gap-1.5 mb-4 border-b border-slate-100 pb-0">
        {CATEGORIAS.map((cat) => {
          const Icon = cat.icon
          const count = archivos.filter((a) => a.categoria === cat.key).length
          return (
            <button
              key={cat.key}
              onClick={() => setCategoriaActiva(cat.key)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px transition-colors",
                categoriaActiva === cat.key
                  ? "border-slate-900 text-slate-900 font-medium"
                  : "border-transparent text-slate-400 hover:text-slate-600"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {cat.label}
              {count > 0 && <span className="text-xs text-slate-400">({count})</span>}
            </button>
          )
        })}
      </div>

      {conDivisiones && (
        <>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {[
              { key: "todas", label: "Todas", n: archivosCategoria.length },
              ...divisiones.map((d) => ({ key: d.id, label: `${d.codigo ? d.codigo + " — " : ""}${d.nombre}`, n: cuentaPorDivision(d.id) })),
              { key: "sin", label: "Sin división", n: cuentaPorDivision(null) },
            ].map((c) => (
              <button
                key={c.key}
                onClick={() => {
                  setFiltroDivision(c.key)
                  setDivisionSubida(c.key === "todas" || c.key === "sin" ? "" : c.key)
                }}
                className={cn(
                  "flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors",
                  filtroDivision === c.key
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                )}
              >
                <Folder className="h-3 w-3" />
                {c.label}
                <span className="opacity-60">({c.n})</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 mb-2 text-xs text-slate-500">
            <span>Elige la carpeta antes de tomar o subir la foto:</span>
            <select
              value={divisionSubida}
              onChange={(e) => setDivisionSubida(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white"
            >
              <option value="">Sin división</option>
              {divisiones.map((d) => (
                <option key={d.id} value={d.id}>{(d.codigo ? d.codigo + " — " : "") + d.nombre}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {categoriaActiva === "fotos" && (
        <label className="flex sm:hidden items-center justify-center gap-2 bg-slate-900 text-white rounded-lg py-3 mb-2 text-sm cursor-pointer">
          <Camera className="h-4 w-4" />
          Tomar foto{conDivisiones ? ` (${nombreDivision(divisionSubida || null)})` : ""}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={subiendo}
            onChange={(e) => { void handleUpload(e.target.files); e.target.value = "" }}
          />
        </label>
      )}

      <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-200 rounded-lg py-4 mb-3 text-sm text-slate-500 hover:border-slate-300 hover:bg-slate-50 cursor-pointer transition-colors">
        {subiendo ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Subiendo...
          </>
        ) : (
          <>
            <Upload className="h-4 w-4" />
            Subir a {CATEGORIAS.find((c) => c.key === categoriaActiva)?.label}
            {conDivisiones ? ` · ${nombreDivision(divisionSubida || null)}` : ""}
          </>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          disabled={subiendo}
          onChange={(e) => handleUpload(e.target.files)}
        />
      </label>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-600 mb-3">
          {error}
        </div>
      )}

      {aviso && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-emerald-700 mb-3">
          {aviso}
        </div>
      )}

      {archivosVisibles.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-6">
          {archivosCategoria.length === 0 ? "Sin archivos en esta categoría todavía." : "Esta carpeta está vacía."}
        </p>
      ) : vistaMiniaturas ? (
        <>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {fotosPagina.map((f, i) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setVisor(i)}
                title={f.nombre_archivo}
                className="group relative aspect-square rounded-lg overflow-hidden border border-slate-200 bg-slate-100"
              >
                {esVideo(f.nombre_archivo) ? (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-800 text-white">
                    <Play className="h-7 w-7" />
                    <span className="text-[10px] px-2 truncate max-w-full opacity-70">{f.nombre_archivo}</span>
                  </span>
                ) : miniaturas[f.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={miniaturas[f.id]}
                    alt={f.nombre_archivo}
                    loading="lazy"
                    onError={() => { void usarOriginal(f) }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-slate-300" />
                  </span>
                )}
                {conDivisiones && filtroDivision === "todas" && f.proceso_id && (
                  <span className="absolute left-1 bottom-1 max-w-[90%] truncate text-[10px] bg-black/60 text-white rounded px-1.5 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    {nombreDivision(f.proceso_id)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {archivosVisibles.length > visibles && (
            <div className="flex justify-center mt-3">
              <button
                type="button"
                onClick={() => setVisibles((v) => v + POR_PAGINA)}
                className="text-sm text-blue-600 hover:underline"
              >
                Ver más ({archivosVisibles.length - visibles} restantes)
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-1.5">
          {archivosVisibles.map((archivo) => (
            <div
              key={archivo.id}
              className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-50 group"
            >
              <FileIcon className="h-4 w-4 text-slate-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-700 truncate">{archivo.nombre_archivo}</p>
                <p className="text-xs text-slate-400">
                  {formatBytes(archivo.tamano_bytes)}
                  {archivo.subido_por_nombre && ` · ${archivo.subido_por_nombre}`}
                  {conDivisiones && filtroDivision === "todas" && ` · ${nombreDivision(archivo.proceso_id)}`}
                  {" · "}
                  {new Date(archivo.created_at).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}
                </p>
              </div>
              <button
                onClick={() => handleDescargar(archivo)}
                disabled={descargando === archivo.id}
                className="text-slate-400 hover:text-slate-700 disabled:opacity-50 shrink-0"
                title="Descargar"
              >
                {descargando === archivo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </button>
              {conDivisiones && (
                <select
                  value={archivo.proceso_id ?? ""}
                  onChange={(e) => handleMover(archivo, e.target.value)}
                  disabled={isPending}
                  title="Mover a otra carpeta"
                  className="w-28 shrink-0 border border-slate-200 rounded px-1 py-0.5 text-[11px] text-slate-500 bg-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  <option value="">Sin división</option>
                  {divisiones.map((d) => (
                    <option key={d.id} value={d.id}>{(d.codigo ? d.codigo + " — " : "") + d.nombre}</option>
                  ))}
                </select>
              )}
              <button
                onClick={() => handleCompartir(archivo)}
                disabled={compartiendo === archivo.id}
                className="text-slate-400 hover:text-slate-700 disabled:opacity-50 shrink-0"
                title="Compartir archivo"
              >
                {compartiendo === archivo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              </button>
              {esDueno && (
                <button
                  onClick={() => handleEliminar(archivo)}
                  disabled={isPending}
                  className="text-slate-300 hover:text-red-600 disabled:opacity-50 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Eliminar"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {visor !== null && fotosPagina[visor] && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col" onClick={() => setVisor(null)}>
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-white shrink-0" onClick={(e) => e.stopPropagation()}>
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{fotosPagina[visor].nombre_archivo}</p>
              <p className="text-xs text-white/60 truncate">
                {visor + 1} / {fotosPagina.length}
                {conDivisiones && ` · ${nombreDivision(fotosPagina[visor].proceso_id)}`}
                {" · "}
                {new Date(fotosPagina[visor].created_at).toLocaleString("es-MX", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
                {` · Subida por ${fotosPagina[visor].subido_por_nombre ?? "—"}`}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {conDivisiones && (
                <select
                  value={fotosPagina[visor].proceso_id ?? ""}
                  onChange={(e) => handleMover(fotosPagina[visor], e.target.value)}
                  disabled={isPending}
                  className="max-w-[10rem] border border-white/30 rounded px-1.5 py-1 text-xs bg-black/40 text-white"
                  title="Mover a otra carpeta"
                >
                  <option value="">Sin división</option>
                  {divisiones.map((d) => (
                    <option key={d.id} value={d.id}>{(d.codigo ? d.codigo + " — " : "") + d.nombre}</option>
                  ))}
                </select>
              )}
              <button onClick={() => handleDescargar(fotosPagina[visor])} title="Descargar" className="hover:text-white/70"><Download className="h-5 w-5" /></button>
              <button onClick={() => handleCompartir(fotosPagina[visor])} title="Compartir archivo" className="hover:text-white/70"><Share2 className="h-5 w-5" /></button>
              {esDueno && (
                <button
                  onClick={() => { const f = fotosPagina[visor]; setVisor(null); handleEliminar(f) }}
                  title="Eliminar"
                  className="hover:text-red-400"
                ><Trash2 className="h-5 w-5" /></button>
              )}
              <button onClick={() => setVisor(null)} title="Cerrar" className="hover:text-white/70"><X className="h-6 w-6" /></button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center relative px-12 pb-6">
            {visor > 0 && (
              <button
                className="absolute left-2 top-1/2 -translate-y-1/2 text-white p-2 rounded-full bg-black/40 hover:bg-black/60"
                onClick={(e) => { e.stopPropagation(); setVisor(visor - 1) }}
              ><ChevronLeft className="h-6 w-6" /></button>
            )}
            {urlVisor ? (
              esVideo(fotosPagina[visor].nombre_archivo) ? (
                <video src={urlVisor} controls autoPlay playsInline className="max-w-full max-h-full" onClick={(e) => e.stopPropagation()} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={urlVisor} alt={fotosPagina[visor].nombre_archivo} className="max-w-full max-h-full object-contain" onClick={(e) => e.stopPropagation()} />
              )
            ) : (
              <Loader2 className="h-8 w-8 animate-spin text-white/60" />
            )}
            {visor < fotosPagina.length - 1 && (
              <button
                className="absolute right-2 top-1/2 -translate-y-1/2 text-white p-2 rounded-full bg-black/40 hover:bg-black/60"
                onClick={(e) => { e.stopPropagation(); setVisor(visor + 1) }}
              ><ChevronRight className="h-6 w-6" /></button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
