"use client"

import { useRef, useState, useTransition } from "react"
import {
  Ruler, Camera, FileText, Folder, Upload, Download,
  Trash2, File as FileIcon, Loader2, Share2,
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
    </div>
  )
}
