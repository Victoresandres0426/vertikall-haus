"use client"

import { useMemo, useRef, useState, useTransition } from "react"
import {
  ClipboardCheck, ExternalLink, Phone, Copy, Check, ChevronDown, ChevronRight,
  AlertTriangle, Link2, Trash2, Clock, UploadCloud, Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  calcularInspecciones, vencimientoPermiso, textoSolicitud,
  type InspeccionDB, type ActividadAvance, type InspeccionCalculada,
} from "@/lib/inspecciones/calculo"
import { JURISDICCIONES, REGLA_SOLICITUD_MIAMI_DADE, URL_SEGUIMIENTO_MIAMI_DADE, type Retencion } from "@/lib/inspecciones/plantilla"
import { leerPermisoConIA, type PermisoLeido } from "./inspecciones-ia"
import {
  crearPermiso, vincularActividades, actualizarInspeccion, eliminarInspeccion,
  actualizarRetencion, eliminarPermiso, actualizarContactoPermiso,
} from "./inspecciones-actions"

export type PermisoDB = {
  id: string
  jurisdiccion: string
  numero_permiso: string
  numero_proceso: string | null
  folio: string | null
  direccion: string | null
  fecha_emision: string | null
  url_solicitud: string
  telefono_inspecciones: string | null
  telefono_bomberos: string | null
  retenciones: Retencion[]
}

const hoyISO = () => new Date().toISOString().slice(0, 10)

const ESTADO: Record<string, { label: string; cls: string }> = {
  pendiente: { label: "Pendiente", cls: "bg-slate-100 text-slate-600" },
  solicitada: { label: "Solicitada", cls: "bg-blue-100 text-blue-700" },
  aprobada: { label: "Aprobada", cls: "bg-emerald-100 text-emerald-700" },
  rechazada: { label: "Rechazada · repetir", cls: "bg-red-100 text-red-700" },
  no_aplica: { label: "No aplica", cls: "bg-slate-100 text-slate-400" },
}

const inputCls = "border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"

// ──────────────────────────────────────────────
// Sin permiso cargado todavía
// ──────────────────────────────────────────────
function FormPermiso({ proyectoId, direccionInicial }: { proyectoId: string; direccionInicial: string }) {
  const [numero, setNumero] = useState("")
  const [proceso, setProceso] = useState("")
  const [folio, setFolio] = useState("")
  const [direccion, setDireccion] = useState(direccionInicial)
  const [emision, setEmision] = useState("")
  const [plantilla, setPlantilla] = useState(true)
  const [error, setError] = useState("")
  const [isPending, startTransition] = useTransition()
  const [leyendo, setLeyendo] = useState(false)
  const [leido, setLeido] = useState<PermisoLeido | null>(null)
  const archivoRef = useRef<HTMLInputElement>(null)

  const leerArchivo = async (archivo: File | undefined) => {
    if (!archivo) return
    setLeyendo(true)
    setError("")
    setLeido(null)
    const fd = new FormData()
    fd.append("archivo", archivo)
    const res = await leerPermisoConIA(fd)
    setLeyendo(false)
    if (archivoRef.current) archivoRef.current.value = ""
    if (res.error || !res.datos) {
      setError(res.error ?? "No se pudo leer el archivo.")
      return
    }
    const d = res.datos
    setLeido(d)
    setNumero(d.numero_permiso)
    setProceso(d.numero_proceso ?? "")
    setFolio(d.folio ?? "")
    if (d.direccion) setDireccion(d.direccion)
    setEmision(d.fecha_emision ?? "")
  }

  const enviar = () => {
    setError("")
    startTransition(async () => {
      const res = await crearPermiso(proyectoId, {
        numero_permiso: numero, numero_proceso: proceso, folio, direccion,
        fecha_emision: emision, usar_plantilla: plantilla,
        leido: leido ? { inspecciones: leido.inspecciones, retenciones: leido.retenciones } : null,
      })
      if (res.error) setError(res.error)
    })
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-2xl">
      <div>
        <p className="text-sm font-semibold text-slate-800 flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-slate-400" /> Cargar el permiso de construcción
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Con los datos de la tarjeta del permiso (Building Permit and Inspection Record) la app arma la lista de
          inspecciones, las liga al avance real de las actividades y te avisa cuándo pedir cada una.
        </p>
      </div>
      <label className={cn(
        "flex flex-col items-center justify-center gap-1 border-2 border-dashed rounded-xl px-4 py-5 text-center cursor-pointer transition-colors",
        leyendo ? "border-slate-200 bg-slate-50" : "border-blue-300 bg-blue-50 hover:bg-blue-100"
      )}>
        {leyendo ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : <UploadCloud className="h-5 w-5 text-blue-600" />}
        <span className="text-sm font-medium text-slate-800">
          {leyendo ? "Leyendo la tarjeta del permiso…" : "Subir la tarjeta del permiso (PDF) y que la app lea los datos"}
        </span>
        <span className="text-xs text-slate-500">Toma unos 20–30 segundos. Después puedes revisar y corregir los campos.</span>
        <input ref={archivoRef} type="file" accept="application/pdf,image/*" className="hidden" disabled={leyendo}
          onChange={(e) => leerArchivo(e.target.files?.[0])} />
      </label>
      {leido && (
        <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          Leí el permiso {leido.numero_permiso}: {leido.inspecciones.length} inspecciones y {leido.retenciones.length} retenciones.
          Revisa los campos y pulsa «Cargar permiso».
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-slate-500">Permit # *
          <input className={cn(inputCls, "w-full mt-1")} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="2027004930" />
        </label>
        <label className="text-xs text-slate-500">Process number
          <input className={cn(inputCls, "w-full mt-1")} value={proceso} onChange={(e) => setProceso(e.target.value)} placeholder="C2026131199" />
        </label>
        <label className="text-xs text-slate-500">Folio
          <input className={cn(inputCls, "w-full mt-1")} value={folio} onChange={(e) => setFolio(e.target.value)} placeholder="3049140880010" />
        </label>
        <label className="text-xs text-slate-500">Fecha de emisión
          <input type="date" className={cn(inputCls, "w-full mt-1")} value={emision} onChange={(e) => setEmision(e.target.value)} />
        </label>
        <label className="text-xs text-slate-500 sm:col-span-2">Job site address
          <input className={cn(inputCls, "w-full mt-1")} value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="13301 SW 41 ST" />
        </label>
      </div>
      {!leido && <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={plantilla} onChange={(e) => setPlantilla(e.target.checked)} className="mt-1" />
        <span>
          Cargar la lista estándar de Miami-Dade para vivienda nueva (Building, Mechanical, Plumbing, Electrical, techo,
          ventanas, garage) y las retenciones previas al final.
          <span className="block text-xs text-slate-400">Después puedes quitar las que tu permiso no pida.</span>
        </span>
      </label>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <Button onClick={enviar} isLoading={isPending}>Cargar permiso</Button>
    </div>
  )
}

// ──────────────────────────────────────────────
// Jurisdicción: enlace y teléfonos editables por proyecto
// ──────────────────────────────────────────────
const esMiamiDade = (p: { url_solicitud: string; jurisdiccion: string }) =>
  /miamidade\.gov/i.test(p.url_solicitud) || /miami-dade/i.test(p.jurisdiccion)

function EditorJurisdiccion({ proyectoId, permiso }: { proyectoId: string; permiso: PermisoDB }) {
  const [abierto, setAbierto] = useState(false)
  const [jur, setJur] = useState(permiso.jurisdiccion)
  const [url, setUrl] = useState(permiso.url_solicitud)
  const [telI, setTelI] = useState(permiso.telefono_inspecciones ?? "")
  const [telB, setTelB] = useState(permiso.telefono_bomberos ?? "")
  const [error, setError] = useState("")
  const [isPending, startTransition] = useTransition()

  const aplicarPreset = (nombre: string) => {
    const j = JURISDICCIONES.find((x) => x.nombre === nombre)
    if (!j) return
    setJur(j.nombre); setUrl(j.url); setTelI(j.telInspecciones); setTelB(j.telBomberos)
  }

  const guardar = () => {
    setError("")
    startTransition(async () => {
      const r = await actualizarContactoPermiso(proyectoId, permiso.id, {
        jurisdiccion: jur, url_solicitud: url, telefono_inspecciones: telI, telefono_bomberos: telB,
      })
      if (r.error) setError(r.error)
      else setAbierto(false)
    })
  }

  const campo = "w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
  return (
    <div className="w-full">
      <button type="button" onClick={() => setAbierto(!abierto)} className="text-xs text-slate-500 hover:text-slate-800 underline">
        {abierto ? "Cerrar" : "Cambiar ciudad / enlace de solicitud"}
      </button>
      {abierto && (
        <div className="mt-2 grid sm:grid-cols-2 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <label className="sm:col-span-2 text-xs text-slate-500">
            Usar datos de
            <select className={campo} defaultValue="" onChange={(e) => aplicarPreset(e.target.value)}>
              <option value="">— elegir ciudad/condado —</option>
              {JURISDICCIONES.map((j) => <option key={j.nombre} value={j.nombre}>{j.nombre}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-500">Jurisdicción
            <input className={campo} value={jur} onChange={(e) => setJur(e.target.value)} />
          </label>
          <label className="text-xs text-slate-500">Enlace donde se solicita la inspección
            <input className={campo} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
          </label>
          <label className="text-xs text-slate-500">Teléfono de inspecciones
            <input className={campo} value={telI} onChange={(e) => setTelI(e.target.value)} />
          </label>
          <label className="text-xs text-slate-500">Teléfono de bomberos
            <input className={campo} value={telB} onChange={(e) => setTelB(e.target.value)} />
          </label>
          {error && <p className="sm:col-span-2 text-xs text-red-600">{error}</p>}
          <div className="sm:col-span-2">
            <Button onClick={guardar} isLoading={isPending}>Guardar</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function textoParaClaude(permiso: PermisoDB, insp: InspeccionCalculada): string {
  return [
    "Solicita esta inspección en el portal de la ciudad usando el navegador (Claude in Chrome).",
    `Abre: ${permiso.url_solicitud}`,
    `Permiso #: ${permiso.numero_permiso}`,
    `Código de inspección: ${insp.codigo} — ${insp.nombre}`,
    permiso.direccion ? `Dirección de la obra: ${permiso.direccion}` : "",
    permiso.folio ? `Folio: ${permiso.folio}` : "",
    "Fecha deseada: el próximo día hábil disponible (la solicitud debe hacerse antes de las 4 PM del día hábil previo).",
    "Llena todos los campos y DETENTE antes de enviar: muéstrame un resumen y espera mi confirmación para pulsar el botón final.",
  ].filter(Boolean).join("\n")
}

// ──────────────────────────────────────────────
// Tarjeta "por pedir ahora"
// ──────────────────────────────────────────────
function TarjetaPorPedir({ proyectoId, permiso, insp, puedeGestionar }: {
  proyectoId: string; permiso: PermisoDB; insp: InspeccionCalculada; puedeGestionar: boolean
}) {
  const [copiado, setCopiado] = useState(false)
  const [isPending, startTransition] = useTransition()

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoSolicitud(permiso, insp))
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch { /* sin portapapeles */ }
  }

  const [copiadoIA, setCopiadoIA] = useState(false)
  const copiarParaClaude = async () => {
    try {
      await navigator.clipboard.writeText(textoParaClaude(permiso, insp))
      setCopiadoIA(true)
      setTimeout(() => setCopiadoIA(false), 2000)
    } catch { /* sin portapapeles */ }
  }

  const marcarSolicitada = () =>
    startTransition(async () => {
      await actualizarInspeccion(proyectoId, insp.id, { estado: "solicitada", fecha_solicitud: hoyISO() })
    })

  const esBomberos = /fire/i.test(insp.area)

  return (
    <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">
            {insp.estado === "rechazada" ? "Volver a solicitar" : "Toca pedir esta inspección"}
          </p>
          <p className="text-sm font-semibold text-slate-900 mt-0.5">
            <span className="font-mono bg-white border border-amber-200 rounded px-1.5 py-0.5 mr-2">{insp.codigo}</span>
            {insp.nombre}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {insp.area} · avance real de lo ligado: {Math.round(insp.avancePct ?? 0)}% (mínimo {Math.round(insp.minPct ?? 0)}%)
          </p>
        </div>
      </div>

      {insp.bloqueadaPor.length > 0 && (
        <p className="text-xs text-amber-800 bg-amber-100 rounded-lg px-3 py-2 flex gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Antes deben estar aprobadas: {insp.bloqueadaPor.join(" · ")}</span>
        </p>
      )}

      <div className="bg-white border border-amber-200 rounded-lg p-3 text-xs text-slate-700 space-y-0.5 font-mono">
        <p>Permit #: <b>{permiso.numero_permiso}</b></p>
        <p>Inspection type: <b>{insp.codigo}</b> — {insp.nombre}</p>
        {permiso.direccion && <p>Job site address: {permiso.direccion}</p>}
        {permiso.folio && <p>Folio: {permiso.folio}</p>}
      </div>

      {!esBomberos && esMiamiDade(permiso) && (
        <p className="text-xs text-slate-600">{REGLA_SOLICITUD_MIAMI_DADE}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {esBomberos ? (
          permiso.telefono_bomberos && (
            <a href={`tel:${permiso.telefono_bomberos.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-sm font-medium bg-slate-900 text-white rounded-lg px-3 py-1.5">
              <Phone className="h-4 w-4" /> Bomberos {permiso.telefono_bomberos}
            </a>
          )
        ) : (
          <a href={permiso.url_solicitud} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium bg-slate-900 text-white rounded-lg px-3 py-1.5">
            <ExternalLink className="h-4 w-4" /> Solicitar en línea
          </a>
        )}
        <button type="button" onClick={copiar} className="inline-flex items-center gap-1.5 text-sm font-medium border border-slate-300 bg-white rounded-lg px-3 py-1.5 hover:bg-slate-50">
          {copiado ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} {copiado ? "Copiado" : "Copiar datos"}
        </button>
        {!esBomberos && (
          <button type="button" onClick={copiarParaClaude} title="Copia una instrucción lista para pegársela a Claude, que llena el formulario y se detiene antes de enviar" className="inline-flex items-center gap-1.5 text-sm font-medium border border-slate-300 bg-white rounded-lg px-3 py-1.5 hover:bg-slate-50">
            {copiadoIA ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} {copiadoIA ? "Copiado" : "Copiar para Claude"}
          </button>
        )}
        {!esBomberos && permiso.telefono_inspecciones && (
          <a href={`tel:${permiso.telefono_inspecciones.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-sm font-medium border border-slate-300 bg-white rounded-lg px-3 py-1.5 hover:bg-slate-50">
            <Phone className="h-4 w-4" /> {permiso.telefono_inspecciones}
          </a>
        )}
        {puedeGestionar && (
          <button type="button" onClick={marcarSolicitada} disabled={isPending} className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 border border-emerald-300 bg-emerald-50 rounded-lg px-3 py-1.5 hover:bg-emerald-100 disabled:opacity-50">
            <Check className="h-4 w-4" /> Ya la solicité
          </button>
        )}
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────
// Fila de inspección
// ──────────────────────────────────────────────
function FilaInspeccion({ proyectoId, insp, actividades, puedeGestionar }: {
  proyectoId: string; insp: InspeccionCalculada; actividades: ActividadAvance[]; puedeGestionar: boolean
}) {
  const [editando, setEditando] = useState(false)
  const [sel, setSel] = useState<string[]>(insp.actividades_ids)
  const [busca, setBusca] = useState("")
  const [error, setError] = useState("")
  const [isPending, startTransition] = useTransition()

  const e = ESTADO[insp.estado]

  const cambiar = (campos: Parameters<typeof actualizarInspeccion>[2]) => {
    setError("")
    startTransition(async () => {
      const res = await actualizarInspeccion(proyectoId, insp.id, campos)
      if (res.error) setError(res.error)
    })
  }

  const guardarLinks = () => {
    setError("")
    startTransition(async () => {
      const res = await vincularActividades(proyectoId, insp.id, sel)
      if (res.error) setError(res.error)
      else setEditando(false)
    })
  }

  const filtradas = actividades.filter((a) => {
    const t = `${a.codigo} ${a.nombre} ${a.proceso}`.toLowerCase()
    return t.includes(busca.toLowerCase())
  })

  return (
    <div className={cn("px-4 py-3 space-y-2", isPending && "opacity-60")}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">{insp.codigo}</span>
            <span className="text-sm font-medium text-slate-800">{insp.nombre}</span>
            <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full", e.cls)}>{e.label}</span>
            {insp.porPedir && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500 text-white">Pedir ahora</span>}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">{insp.area}</p>
        </div>

        {puedeGestionar && (
          <select
            value={insp.estado}
            onChange={(ev) => {
              const estado = ev.target.value as InspeccionCalculada["estado"]
              cambiar({
                estado,
                fecha_solicitud: estado === "solicitada" && !insp.fecha_solicitud ? hoyISO() : undefined,
                fecha_inspeccion: estado === "aprobada" && !insp.fecha_inspeccion ? hoyISO() : undefined,
              })
            }}
            className={cn(inputCls, "text-xs py-1")}
          >
            <option value="pendiente">Pendiente</option>
            <option value="solicitada">Solicitada</option>
            <option value="aprobada">Aprobada</option>
            <option value="rechazada">Rechazada</option>
            <option value="no_aplica">No aplica</option>
          </select>
        )}
      </div>

      {/* Avance ligado */}
      <div className="flex items-center gap-3 flex-wrap text-xs">
        {insp.vinculadas === 0 ? (
          <span className="text-amber-600 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> Sin actividades ligadas: no puedo avisarte</span>
        ) : (
          <>
            <div className="w-28 bg-slate-100 rounded-full h-1.5 relative">
              <div
                className={cn("h-1.5 rounded-full", insp.lista ? "bg-emerald-500" : "bg-slate-500")}
                style={{ width: `${Math.min(100, Math.round(insp.avancePct ?? 0))}%` }}
              />
              <div className="absolute top-[-2px] h-2.5 w-px bg-amber-500" style={{ left: `${insp.umbral_pct}%` }} title={`Aviso al ${insp.umbral_pct}%`} />
            </div>
            <span className="text-slate-500">
              {Math.round(insp.avancePct ?? 0)}% · {insp.vinculadas} actividad{insp.vinculadas === 1 ? "" : "es"} · avisa al {insp.umbral_pct}%
            </span>
          </>
        )}
        {puedeGestionar && (
          <button type="button" onClick={() => setEditando((v) => !v)} className="text-blue-600 hover:underline flex items-center gap-1">
            <Link2 className="h-3.5 w-3.5" /> {editando ? "Cerrar" : "Vincular actividades"}
          </button>
        )}
        {insp.fecha_solicitud && <span className="text-slate-400 flex items-center gap-1"><Clock className="h-3 w-3" /> Solicitada {insp.fecha_solicitud}</span>}
        {insp.fecha_inspeccion && <span className="text-slate-400">Inspección {insp.fecha_inspeccion}</span>}
        {insp.bloqueadaPor.length > 0 && insp.estado === "pendiente" && (
          <span className="text-slate-400">Espera: {insp.bloqueadaPor.length} inspección{insp.bloqueadaPor.length === 1 ? "" : "es"} previa{insp.bloqueadaPor.length === 1 ? "" : "s"}</span>
        )}
      </div>

      {editando && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
          <p className="text-xs text-slate-500">
            Marca las actividades que deben estar terminadas para poder pedir esta inspección. La app avisa cuando <b>todas</b> pasen del {insp.umbral_pct}% de avance real.
          </p>
          <div className="flex gap-2 items-center">
            <input className={cn(inputCls, "flex-1 text-xs py-1")} placeholder="Buscar actividad…" value={busca} onChange={(ev) => setBusca(ev.target.value)} />
            <label className="text-xs text-slate-500 flex items-center gap-1">Avisar al
              <input
                type="number" min={1} max={100} defaultValue={insp.umbral_pct}
                onBlur={(ev) => { const v = Number(ev.target.value); if (v >= 1 && v <= 100 && v !== insp.umbral_pct) cambiar({ umbral_pct: v }) }}
                className={cn(inputCls, "w-16 text-xs py-1")}
              />%
            </label>
          </div>
          <div className="max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-50">
            {filtradas.map((a) => (
              <label key={a.id} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={sel.includes(a.id)}
                  onChange={(ev) => setSel(ev.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))}
                />
                <span className="font-mono text-slate-400">{a.codigo}</span>
                <span className="flex-1 truncate text-slate-700">{a.nombre}</span>
                <span className="text-slate-400 shrink-0">{a.proceso}</span>
                <span className="font-semibold text-slate-600 w-9 text-right">{Math.round(a.avance)}%</span>
              </label>
            ))}
            {filtradas.length === 0 && <p className="px-3 py-3 text-xs text-slate-400">Sin resultados.</p>}
          </div>
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => { if (confirm("¿Quitar esta inspección de la lista?")) startTransition(async () => { await eliminarInspeccion(proyectoId, insp.id) }) }} className="text-xs text-red-500 hover:underline flex items-center gap-1">
              <Trash2 className="h-3.5 w-3.5" /> Quitar inspección
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setSel(insp.actividades_ids); setEditando(false) }} className="text-xs text-slate-500 px-2">Cancelar</button>
              <Button onClick={guardarLinks} isLoading={isPending}>Guardar</Button>
            </div>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}

// ──────────────────────────────────────────────
// Pestaña
// ──────────────────────────────────────────────
export function InspeccionesProyecto({
  proyectoId, permiso, inspecciones, actividades, puedeGestionar, direccionProyecto,
}: {
  proyectoId: string
  permiso: PermisoDB | null
  inspecciones: InspeccionDB[]
  actividades: ActividadAvance[]
  puedeGestionar: boolean
  direccionProyecto: string
}) {
  const [retAbiertas, setRetAbiertas] = useState(false)
  const [isPending, startTransition] = useTransition()

  const calc = useMemo(() => calcularInspecciones(inspecciones, actividades), [inspecciones, actividades])

  if (!permiso) {
    return puedeGestionar ? (
      <FormPermiso proyectoId={proyectoId} direccionInicial={direccionProyecto} />
    ) : (
      <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">
        Todavía no se ha cargado el permiso de este proyecto.
      </p>
    )
  }

  const porPedir = calc.filter((i) => i.porPedir)
  const aprobadas = calc.filter((i) => i.estado === "aprobada").length
  const aplican = calc.filter((i) => i.estado !== "no_aplica").length
  const sinLigar = calc.filter((i) => i.vinculadas === 0 && ["pendiente", "rechazada"].includes(i.estado)).length
  const venc = vencimientoPermiso(permiso.fecha_emision, inspecciones)

  const etapas = Array.from(new Set(calc.map((i) => `${i.etapa_orden}|${i.etapa}`))).sort()
  const retPend = permiso.retenciones.filter((r) => !r.cumplida).length

  return (
    <div className="space-y-5">
      {/* Datos del permiso */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-slate-400">{permiso.jurisdiccion} · Permit #</p>
          <p className="text-lg font-bold text-slate-900">{permiso.numero_permiso}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {[permiso.direccion, permiso.folio && `Folio ${permiso.folio}`, permiso.numero_proceso && `Proceso ${permiso.numero_proceso}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div className="text-center">
            <p className="text-xl font-bold text-slate-800">{aprobadas}/{aplican}</p>
            <p className="text-xs text-slate-400">aprobadas</p>
          </div>
          {venc && (
            <div className={cn("text-center", venc.dias < 30 ? "text-red-600" : "text-slate-700")}>
              <p className="text-sm font-semibold">{venc.fecha}</p>
              <p className="text-xs">{venc.dias >= 0 ? `Permiso vence en ${venc.dias} días` : `Venció hace ${-venc.dias} días`}</p>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <a href={permiso.url_solicitud} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline flex items-center gap-1">
              <ExternalLink className="h-3.5 w-3.5" /> Solicitar inspección en línea
            </a>
            {esMiamiDade(permiso) && (
              <a href={URL_SEGUIMIENTO_MIAMI_DADE} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline flex items-center gap-1">
                <ExternalLink className="h-3.5 w-3.5" /> Ver ruta del inspector (seguimiento)
              </a>
            )}
            {permiso.telefono_inspecciones && <span className="text-xs text-slate-500 flex items-center gap-1"><Phone className="h-3.5 w-3.5" /> {permiso.telefono_inspecciones} (7–8 AM)</span>}
            {permiso.telefono_bomberos && <span className="text-xs text-slate-500 flex items-center gap-1"><Phone className="h-3.5 w-3.5" /> Bomberos {permiso.telefono_bomberos}</span>}
          </div>
        </div>
        {puedeGestionar && <EditorJurisdiccion key={permiso.id} proyectoId={proyectoId} permiso={permiso} />}
      </div>

      {sinLigar > 0 && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {sinLigar} inspección{sinLigar === 1 ? "" : "es"} no tiene{sinLigar === 1 ? "" : "n"} actividades ligadas, así que la app no puede avisarte cuándo pedirla{sinLigar === 1 ? "" : "s"}.
            Usa «Vincular actividades» en cada una.
          </span>
        </p>
      )}

      {/* Por pedir ahora */}
      {porPedir.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" /> Por pedir ahora
            <span className="text-xs font-normal text-slate-400">· {porPedir.length}</span>
          </h2>
          {porPedir.map((i) => (
            <TarjetaPorPedir key={i.id} proyectoId={proyectoId} permiso={permiso} insp={i} puedeGestionar={puedeGestionar} />
          ))}
        </section>
      )}

      {/* Lista por etapa */}
      {etapas.map((clave) => {
        const [orden, nombre] = clave.split("|")
        const items = calc.filter((i) => `${i.etapa_orden}|${i.etapa}` === clave).sort((a, b) => a.orden - b.orden)
        const hechas = items.filter((i) => i.estado === "aprobada").length
        return (
          <section key={clave}>
            <h2 className="text-sm font-semibold text-slate-700 mb-2 flex items-center gap-2">
              {nombre}
              <span className="text-xs font-normal text-slate-400">· {hechas}/{items.length}</span>
              <span className="hidden">{orden}</span>
            </h2>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {items.map((i) => (
                <FilaInspeccion key={i.id} proyectoId={proyectoId} insp={i} actividades={actividades} puedeGestionar={puedeGestionar} />
              ))}
            </div>
          </section>
        )
      })}

      {calc.length === 0 && (
        <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">
          Este permiso no tiene inspecciones cargadas.
        </p>
      )}

      {/* Retenciones */}
      {permiso.retenciones.length > 0 && (
        <section>
          <button type="button" onClick={() => setRetAbiertas((v) => !v)} className="flex items-center gap-2 mb-2 text-left">
            <h2 className="text-sm font-semibold text-slate-700">Retenciones antes del final (completion holds)</h2>
            <span className="text-xs text-slate-400">· {retPend} pendiente{retPend === 1 ? "" : "s"}</span>
            {retAbiertas ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
          </button>
          {retAbiertas && (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {permiso.retenciones.map((r) => (
                <label key={r.codigo} className="flex items-center gap-3 px-4 py-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={r.cumplida}
                    disabled={!puedeGestionar || isPending}
                    onChange={(ev) => startTransition(async () => { await actualizarRetencion(proyectoId, permiso.id, r.codigo, ev.target.checked) })}
                  />
                  <span className="font-mono text-xs bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">{r.codigo}</span>
                  <span className={cn("flex-1", r.cumplida ? "text-slate-400 line-through" : "text-slate-700")}>{r.descripcion}</span>
                </label>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Reglas del condado */}
      <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
        <p className="font-semibold text-slate-600">Recuerda</p>
        <p>• Ten a la mano el número de permiso (10 dígitos) y el código de 3 dígitos de la inspección.</p>
        <p>• Rough eléctrico, plomería y mecánico deben estar aprobados antes de pedir framing.</p>
        <p>• El permiso vence a los 180 días de la emisión o de la última inspección aprobada.</p>
        <p>• Las inspecciones de bomberos se piden por teléfono.</p>
        {puedeGestionar && (
          <button
            type="button"
            onClick={() => { if (confirm("¿Eliminar el permiso y todas sus inspecciones?")) startTransition(async () => { await eliminarPermiso(proyectoId, permiso.id) }) }}
            className="text-red-500 hover:underline pt-1"
          >
            Eliminar este permiso
          </button>
        )}
      </div>
    </div>
  )
}
