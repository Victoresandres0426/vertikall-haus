"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Camera, ImagePlus, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"

// Solo el subcontratista ve este form. La subida va directo a Storage y las
// políticas RLS (migración 169) son las que realmente limitan: solo su
// proyecto y solo la carpeta 'fotos'.
export function SubirFotosForm({ proyectoId, en }: { proyectoId: string; en: boolean }) {
  const router = useRouter()
  const camaraRef = useRef<HTMLInputElement>(null)
  const galeriaRef = useRef<HTMLInputElement>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null)

  const subir = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setSubiendo(true)
    setMensaje(null)
    let ok = 0
    let fallos = 0
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("no_autenticado")

      for (const archivo of Array.from(files)) {
        try {
          const limpio = archivo.name.replace(/[^a-zA-Z0-9._-]/g, "_")
          const path = `${proyectoId}/fotos/${Date.now()}-${limpio}`
          const { error: e1 } = await supabase.storage.from("proyecto-archivos").upload(path, archivo)
          if (e1) throw e1
          const { error: e2 } = await supabase.from("proyecto_archivos").insert({
            proyecto_id: proyectoId,
            categoria: "fotos",
            nombre_archivo: archivo.name,
            storage_path: path,
            tamano_bytes: archivo.size,
            subido_por: user.id,
          })
          if (e2) throw e2
          ok++
        } catch (e) {
          console.error("Subir foto falló:", e)
          fallos++
        }
      }
    } catch (e) {
      console.error(e)
      fallos = files.length
    } finally {
      setSubiendo(false)
      if (camaraRef.current) camaraRef.current.value = ""
      if (galeriaRef.current) galeriaRef.current.value = ""
    }

    if (ok > 0) router.refresh()
    if (fallos === 0) {
      setMensaje({ ok: true, texto: en ? `${ok} photo(s) uploaded.` : `${ok} foto(s) subida(s).` })
    } else {
      setMensaje({
        ok: false,
        texto: en ? `${fallos} photo(s) could not be uploaded. Try again.` : `No se pudieron subir ${fallos} foto(s). Intenta de nuevo.`,
      })
    }
  }

  const btn =
    "flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium cursor-pointer transition-colors"

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 mb-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className={`${btn} bg-[#3B72D8] text-white hover:bg-[#2f5fb8] ${subiendo ? "opacity-60 pointer-events-none" : ""}`}>
          <Camera className="h-4 w-4" /> {en ? "Take photo" : "Tomar foto"}
          <input
            ref={camaraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => subir(e.target.files)}
          />
        </label>
        <label className={`${btn} bg-[#3B72D8]/10 text-[#3B72D8] hover:bg-[#3B72D8]/20 ${subiendo ? "opacity-60 pointer-events-none" : ""}`}>
          <ImagePlus className="h-4 w-4" /> {en ? "From gallery" : "Desde la galería"}
          <input
            ref={galeriaRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => subir(e.target.files)}
          />
        </label>
      </div>
      {subiendo && (
        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {en ? "Uploading..." : "Subiendo..."}
        </p>
      )}
      {mensaje && <p className={`text-xs ${mensaje.ok ? "text-emerald-600" : "text-red-600"}`}>{mensaje.texto}</p>}
    </div>
  )
}
