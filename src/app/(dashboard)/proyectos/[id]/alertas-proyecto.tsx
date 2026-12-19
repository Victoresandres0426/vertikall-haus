"use client"

import { useState, useTransition } from "react"
import {
  Clock, ChevronDown, ChevronUp, ChevronRight, Zap, CheckCircle, Archive, Download,
} from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge, AlertaBadge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { simularEscenario, CRITERIOS, type CriterioSimulacion } from "@/lib/engine/simulacion"
import { registrarDecision, archivarAlerta, type ResultadoArchivo } from "./alertas-actions"

// Debe coincidir con el tipo Alternativa de src/lib/engine/types.ts
type Alternativa = {
  tipo: string
  descripcion: string
  costo: number
  dias: number // negativo = días que se recuperan (reduce el atraso)
  impacto?: string
  recomendada?: boolean
}

export type AlertaActiva = {
  id: string
  tipo: string
  nivel: string
  estado: string
  titulo: string
  que_ocurrio: string
  causa_probable: string | null
  desviacion_actual: string | null
  proyeccion_sin_accion: string | null
  impacto_financiero: number | null
  fecha_limite_accion: string | null
  rol_que_decide: string | null
  alternativas: Alternativa[]
  actividades: { nombre: string; codigo: string } | null
}

export type AlertaHistorial = {
  id: string
  tipo: string
  nivel: string
  estado: string
  titulo: string
  que_ocurrio: string
  impacto_financiero: number | null
  created_at: string
  cerrada_at: string | null
  resultado: string | null
  nota_cierre: string | null
  archivada: boolean
  actividades: { nombre: string; codigo: string } | null
}

const RESULTADO_LABEL: Record<string, { label: string; cls: string }> = {
  resuelta_con_accion: { label: "Resuelta con acción", cls: "bg-emerald-100 text-emerald-700" },
  resuelta_sola: { label: "Se resolvió sola", cls: "bg-blue-100 text-blue-700" },
  sin_solucion: { label: "Sin solución", cls: "bg-red-100 text-red-700" },
  no_aplica: { label: "No aplicaba", cls: "bg-slate-100 text-slate-600" },
}

const fechaCorta = (iso: string | null) => (iso ? iso.slice(0, 10) : "—")

// ──────────────────────────────────────────────
// Diálogo para archivar
// ──────────────────────────────────────────────
function ArchivarPanel({ alertaId, onListo, onCancelar }: { alertaId: string; onListo: () => void; onCancelar: () => void }) {
  const [resultado, setResultado] = useState<ResultadoArchivo>("sin_solucion")
  const [nota, setNota] = useState("")
  const [error, setError] = useState("")
  const [isPending, startTransition] = useTransition()

  const opciones: { v: ResultadoArchivo; t: string; d: string }[] = [
    { v: "resuelta_con_accion", t: "Se resolvió", d: "Se atendió y el problema quedó solucionado." },
    { v: "sin_solucion", t: "Pasó y no tuvo solución", d: "Ya pasó el momento y no se pudo resolver." },
    { v: "no_aplica", t: "No aplicaba", d: "Falsa alarma o ya no tenía sentido." },
  ]

  const confirmar = () => {
    setError("")
    startTransition(async () => {
      const res = await archivarAlerta(alertaId, resultado, nota)
      if (res.error) setError(res.error)
      else onListo()
    })
  }

  return (
    <div className="mt-4 border border-slate-200 bg-slate-50 rounded-lg p-4 space-y-3">
      <p className="text-sm font-semibold text-slate-800">Archivar alerta</p>
      <p className="text-xs text-slate-500">
        Sale de la lista de activas pero queda guardada en el historial del proyecto para el análisis final.
      </p>
      <div className="space-y-2">
        {opciones.map((o) => (
          <label
            key={o.v}
            className={cn(
              "flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer",
              resultado === o.v ? "border-slate-900 bg-white" : "border-slate-200 bg-white hover:bg-slate-50"
            )}
          >
            <input type="radio" name={`res-${alertaId}`} checked={resultado === o.v} onChange={() => setResultado(o.v)} className="mt-1" />
            <span>
              <span className="block text-sm font-medium text-slate-800">{o.t}</span>
              <span className="block text-xs text-slate-500">{o.d}</span>
            </span>
          </label>
        ))}
      </div>
      <textarea
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        rows={2}
        placeholder="Nota (opcional): qué pasó, qué se aprendió…"
        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancelar} disabled={isPending} className="text-sm text-slate-500 px-3 py-1.5 hover:text-slate-800">
          Cancelar
        </button>
        <Button onClick={confirmar} isLoading={isPending}>Archivar</Button>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────
// Tarjeta de alerta activa (igual al antiguo Centro de Alertas)
// ──────────────────────────────────────────────
function AlertaCard({ alerta, puedeArchivar }: { alerta: AlertaActiva; puedeArchivar: boolean }) {
  const [expandida, setExpandida] = useState(false)
  const [altSeleccionada, setAltSeleccionada] = useState<string | null>(null)
  const [aprobando, setAprobando] = useState(false)
  const [aprobada, setAprobada] = useState(alerta.estado === "en_revision")
  const [criterio, setCriterio] = useState<CriterioSimulacion | null>(null)
  const [archivando, setArchivando] = useState(false)
  const [archivada, setArchivada] = useState(false)
  const [, startTransition] = useTransition()

  const handleAprobar = () => {
    if (!altSeleccionada) return
    const alt = alerta.alternativas.find((a) => a.tipo === altSeleccionada)
    setAprobando(true)
    startTransition(async () => {
      await registrarDecision(alerta.id, altSeleccionada, alt?.descripcion ?? altSeleccionada)
      setAprobando(false)
      setAprobada(true)
    })
  }

  if (archivada) return null

  if (aprobada && !archivando) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <div className="flex items-center gap-3">
          <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-emerald-800">{alerta.titulo}</p>
            <p className="text-sm text-emerald-600">En revisión — decisión ya registrada.</p>
          </div>
          {puedeArchivar && (
            <button
              type="button"
              onClick={() => setArchivando(true)}
              className="flex items-center gap-1 text-sm text-emerald-700 hover:text-emerald-900 shrink-0"
            >
              <Archive className="h-4 w-4" /> Archivar
            </button>
          )}
        </div>
      </div>
    )
  }

  const alts = alerta.alternativas ?? []

  return (
    <Card className={cn("border-l-4", alerta.nivel === "rojo" ? "border-l-red-500" : "border-l-amber-500")}>
      <CardContent className="pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <AlertaBadge nivel={alerta.nivel as "rojo" | "amarillo" | "verde"} />
              <Badge variant="secondary">{alerta.tipo}</Badge>
              {alerta.fecha_limite_accion && (
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Actuar antes: {alerta.fecha_limite_accion}
                </span>
              )}
            </div>
            <h3 className="text-base font-semibold text-slate-900">{alerta.titulo}</h3>
            {alerta.actividades && (
              <p className="text-xs text-slate-500 mt-0.5">
                {alerta.actividades.codigo} · {alerta.actividades.nombre}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {puedeArchivar && !archivando && (
              <button
                type="button"
                onClick={() => { setArchivando(true); setExpandida(true) }}
                className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
              >
                <Archive className="h-4 w-4" /> Archivar
              </button>
            )}
            <button
              onClick={() => setExpandida(!expandida)}
              className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
            >
              {expandida ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              {expandida ? "Menos" : "Ver detalle"}
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-50 rounded-lg p-2.5">
            <p className="text-xs text-slate-400">Qué ocurrió</p>
            <p className="text-xs font-medium text-slate-700 mt-0.5 line-clamp-2">{alerta.que_ocurrio}</p>
          </div>
          <div className="bg-slate-50 rounded-lg p-2.5">
            <p className="text-xs text-slate-400">Desviación</p>
            <p className="text-xs font-medium text-slate-700 mt-0.5">{alerta.desviacion_actual ?? "—"}</p>
          </div>
          <div className={cn("rounded-lg p-2.5", (alerta.impacto_financiero ?? 0) > 0 ? "bg-red-50" : "bg-slate-50")}>
            <p className="text-xs text-slate-400">Impacto financiero</p>
            <p className={cn("text-sm font-bold mt-0.5", (alerta.impacto_financiero ?? 0) > 0 ? "text-red-600" : "text-slate-600")}>
              {(alerta.impacto_financiero ?? 0) > 0 ? `$${alerta.impacto_financiero!.toLocaleString()}` : "Indirecto"}
            </p>
          </div>
        </div>

        {expandida && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {alerta.causa_probable && (
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Causa probable</p>
                  <p className="text-sm text-slate-700">{alerta.causa_probable}</p>
                </div>
              )}
              {alerta.proyeccion_sin_accion && (
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Proyección sin acción</p>
                  <p className="text-sm text-slate-700">{alerta.proyeccion_sin_accion}</p>
                </div>
              )}
            </div>

            {alts.length > 0 && (
              <div>
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-amber-500" />
                    Alternativas de acción
                    {alerta.rol_que_decide && ` · Decide: ${alerta.rol_que_decide.replace("_", " ")}`}
                  </p>
                  {alts.length > 1 && (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                      <span className="text-[10px] text-slate-400 px-1.5">Priorizar:</span>
                      {CRITERIOS.map((c) => (
                        <button
                          key={c.valor}
                          type="button"
                          title={c.descripcion}
                          onClick={() => setCriterio(criterio === c.valor ? null : c.valor)}
                          className={cn(
                            "text-[11px] px-2 py-1 rounded-md font-medium transition-colors",
                            criterio === c.valor ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                          )}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  {(criterio ? simularEscenario(alts, criterio) : alts).map((alt, idx) => {
                    const key = alt.tipo ?? String(idx)
                    const sel = altSeleccionada === key
                    const esMejorSimulada = criterio && idx === 0
                    const diasRecuperados = -(alt.dias ?? 0)
                    return (
                      <button
                        key={key}
                        onClick={() => setAltSeleccionada(key)}
                        className={cn(
                          "w-full text-left rounded-lg border p-3.5 transition-all",
                          sel
                            ? "border-slate-900 bg-slate-900 text-white"
                            : esMejorSimulada
                              ? "border-blue-300 bg-blue-50 hover:bg-blue-100"
                              : alt.recomendada
                                ? "border-emerald-300 bg-emerald-50 hover:bg-emerald-100"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <span className={cn("text-xs font-bold px-1.5 py-0.5 rounded",
                                sel ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700")}>
                                Opción {String.fromCharCode(65 + idx)}
                              </span>
                              <span className="text-sm font-semibold">{alt.descripcion}</span>
                              {esMejorSimulada && !sel && (
                                <span className="text-xs bg-blue-600 text-white px-1.5 py-0.5 rounded">
                                  Mejor en {CRITERIOS.find((c) => c.valor === criterio)?.label.toLowerCase()}
                                </span>
                              )}
                              {alt.recomendada && !sel && !esMejorSimulada && (
                                <span className="text-xs bg-emerald-600 text-white px-1.5 py-0.5 rounded">Recomendada</span>
                              )}
                            </div>
                            {alt.impacto && (
                              <p className={cn("text-xs mt-1", sel ? "text-white/90" : "text-slate-700")}>{alt.impacto}</p>
                            )}
                          </div>
                          {((alt.costo ?? 0) !== 0 || diasRecuperados !== 0) && (
                            <div className="text-right shrink-0">
                              <p className={cn("text-xs", sel ? "text-white/60" : "text-slate-400")}>Costo</p>
                              <p className={cn("text-sm font-bold",
                                (alt.costo ?? 0) > 0
                                  ? sel ? "text-amber-300" : "text-amber-600"
                                  : sel ? "text-emerald-300" : "text-emerald-600")}>
                                {(alt.costo ?? 0) > 0 ? `+$${alt.costo.toLocaleString()}` : (alt.costo ?? 0) < 0 ? `-$${Math.abs(alt.costo).toLocaleString()}` : "Sin costo"}
                              </p>
                              {diasRecuperados !== 0 && (
                                <>
                                  <p className={cn("text-xs mt-0.5", sel ? "text-white/60" : "text-slate-400")}>Días</p>
                                  <p className={cn("text-sm font-bold",
                                    diasRecuperados > 0
                                      ? sel ? "text-emerald-300" : "text-emerald-600"
                                      : sel ? "text-red-300" : "text-red-500")}>
                                    {diasRecuperados > 0 ? `+${diasRecuperados}d` : `${diasRecuperados}d`}
                                  </p>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {altSeleccionada && (
              <div className="flex items-center justify-between bg-slate-900 rounded-lg p-3.5">
                <div>
                  <p className="text-sm font-semibold text-white">
                    Confirmar: {alts.find((a) => a.tipo === altSeleccionada)?.descripcion}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">La decisión quedará registrada con tu nombre, rol y fecha.</p>
                </div>
                <Button onClick={handleAprobar} isLoading={aprobando} className="bg-white text-slate-900 hover:bg-slate-100 shrink-0">
                  Aprobar decisión
                </Button>
              </div>
            )}
          </div>
        )}

        {archivando && (
          <ArchivarPanel
            alertaId={alerta.id}
            onListo={() => setArchivada(true)}
            onCancelar={() => setArchivando(false)}
          />
        )}
      </CardContent>
    </Card>
  )
}

// ──────────────────────────────────────────────
// Historial + análisis
// ──────────────────────────────────────────────
function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v)
  return `"${s.replace(/"/g, '""')}"`
}

function descargarCSV(historial: AlertaHistorial[]) {
  const cab = ["Creada", "Cerrada", "Nivel", "Tipo", "Titulo", "Actividad", "Que ocurrio", "Impacto financiero", "Resultado", "Archivada manualmente", "Nota"]
  const filas = historial.map((h) => [
    fechaCorta(h.created_at), fechaCorta(h.cerrada_at), h.nivel, h.tipo, h.titulo,
    h.actividades ? `${h.actividades.codigo} ${h.actividades.nombre}` : "",
    h.que_ocurrio, h.impacto_financiero ?? "",
    h.resultado ? RESULTADO_LABEL[h.resultado]?.label ?? h.resultado : "",
    h.archivada ? "Sí" : "No", h.nota_cierre ?? "",
  ])
  const csv = "\uFEFF" + [cab, ...filas].map((f) => f.map(csvEscape).join(",")).join("\n")
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = "historial-alertas.csv"
  a.click()
  URL.revokeObjectURL(url)
}

function HistorialAlertas({ historial }: { historial: AlertaHistorial[] }) {
  const [abierto, setAbierto] = useState(false)
  const [filtro, setFiltro] = useState<string>("todas")

  const conteo = historial.reduce<Record<string, number>>((acc, h) => {
    const k = h.resultado ?? "sin_dato"
    acc[k] = (acc[k] ?? 0) + 1
    return acc
  }, {})
  const porTipo = historial.reduce<Record<string, number>>((acc, h) => {
    acc[h.tipo] = (acc[h.tipo] ?? 0) + 1
    return acc
  }, {})
  const impactoSinSolucion = historial
    .filter((h) => h.resultado === "sin_solucion")
    .reduce((s, h) => s + (h.impacto_financiero ?? 0), 0)

  const visibles = historial.filter((h) => filtro === "todas" || h.resultado === filtro)

  return (
    <section>
      <div className="flex items-center gap-2 mb-3">
        <button type="button" onClick={() => setAbierto((v) => !v)} className="flex items-center gap-2 flex-1 min-w-0 text-left">
          <Archive className="h-4 w-4 text-slate-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-700">Historial de alertas</h2>
          <span className="text-xs text-slate-400 shrink-0">· {historial.length}</span>
          {abierto ? <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" /> : <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />}
        </button>
        {abierto && historial.length > 0 && (
          <button
            type="button"
            onClick={() => descargarCSV(historial)}
            className="flex items-center gap-1 text-xs text-blue-600 hover:underline shrink-0"
          >
            <Download className="h-3.5 w-3.5" /> Descargar CSV
          </button>
        )}
      </div>

      {abierto && (
        historial.length === 0 ? (
          <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">
            Aquí se irán guardando todas las alertas que se resuelvan o se archiven, para analizar al final del proyecto qué pasó.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(["resuelta_con_accion", "resuelta_sola", "sin_solucion", "no_aplica"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFiltro(filtro === k ? "todas" : k)}
                  className={cn(
                    "bg-white border rounded-xl p-3 text-left transition-colors",
                    filtro === k ? "border-slate-900" : "border-slate-200 hover:border-slate-300"
                  )}
                >
                  <p className="text-xl font-bold text-slate-800">{conteo[k] ?? 0}</p>
                  <p className="text-xs text-slate-500">{RESULTADO_LABEL[k].label}</p>
                </button>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-1">
              <p>
                <span className="font-semibold text-slate-700">Por tipo: </span>
                {Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n})`).join(" · ")}
              </p>
              {impactoSinSolucion > 0 && (
                <p>
                  <span className="font-semibold text-slate-700">Impacto financiero de las que quedaron sin solución: </span>
                  ${impactoSinSolucion.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {visibles.map((h) => {
                const r = h.resultado ? RESULTADO_LABEL[h.resultado] : null
                return (
                  <div key={h.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-0.5">
                          <AlertaBadge nivel={h.nivel as "rojo" | "amarillo" | "verde"} />
                          <span className="text-xs text-slate-400">{h.tipo}</span>
                          {r && <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full", r.cls)}>{r.label}</span>}
                        </div>
                        <p className="text-sm font-medium text-slate-800">{h.titulo}</p>
                        {h.actividades && <p className="text-xs text-slate-500">{h.actividades.codigo} · {h.actividades.nombre}</p>}
                        {h.nota_cierre && <p className="text-xs text-slate-600 mt-1 italic">“{h.nota_cierre}”</p>}
                      </div>
                      <div className="text-right text-[11px] text-slate-400 shrink-0">
                        <p>Creada {fechaCorta(h.created_at)}</p>
                        <p>Cerrada {fechaCorta(h.cerrada_at)}</p>
                      </div>
                    </div>
                  </div>
                )
              })}
              {visibles.length === 0 && <p className="px-4 py-6 text-sm text-slate-400 text-center">Sin alertas con ese resultado.</p>}
            </div>
          </div>
        )
      )}
    </section>
  )
}

// ──────────────────────────────────────────────
// Pestaña Alertas
// ──────────────────────────────────────────────
export function AlertasProyecto({
  activas,
  historial,
  puedeArchivar,
}: {
  activas: AlertaActiva[]
  historial: AlertaHistorial[]
  puedeArchivar: boolean
}) {
  const [filtroNivel, setFiltroNivel] = useState<"todas" | "rojo" | "amarillo">("todas")

  const rojas = activas.filter((a) => a.nivel === "rojo").length
  const amarillas = activas.filter((a) => a.nivel === "amarillo").length
  const filtradas = activas.filter((a) => filtroNivel === "todas" || a.nivel === filtroNivel)

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => setFiltroNivel(filtroNivel === "rojo" ? "todas" : "rojo")}
          className={cn("rounded-xl border p-4 text-left transition-all",
            filtroNivel === "rojo" ? "border-red-500 bg-red-500 text-white" : "bg-red-50 border-red-200 hover:border-red-300")}
        >
          <p className={cn("text-3xl font-bold", filtroNivel === "rojo" ? "text-white" : "text-red-600")}>{rojas}</p>
          <p className={cn("text-sm font-medium mt-0.5 flex items-center gap-1.5", filtroNivel === "rojo" ? "text-red-100" : "text-red-700")}>
            <span className={cn("h-2 w-2 rounded-full", filtroNivel === "rojo" ? "bg-red-200" : "bg-red-500")} />
            Alertas rojas
          </p>
        </button>
        <button
          onClick={() => setFiltroNivel(filtroNivel === "amarillo" ? "todas" : "amarillo")}
          className={cn("rounded-xl border p-4 text-left transition-all",
            filtroNivel === "amarillo" ? "border-amber-500 bg-amber-500 text-white" : "bg-amber-50 border-amber-200 hover:border-amber-300")}
        >
          <p className={cn("text-3xl font-bold", filtroNivel === "amarillo" ? "text-white" : "text-amber-600")}>{amarillas}</p>
          <p className={cn("text-sm font-medium mt-0.5 flex items-center gap-1.5", filtroNivel === "amarillo" ? "text-amber-100" : "text-amber-700")}>
            <span className={cn("h-2 w-2 rounded-full", filtroNivel === "amarillo" ? "bg-amber-200" : "bg-amber-500")} />
            Alertas amarillas
          </p>
        </button>
      </div>

      <div className="space-y-3">
        {filtradas.length === 0 ? (
          <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 rounded-xl">
            <CheckCircle className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">No hay alertas {filtroNivel !== "todas" ? `de nivel ${filtroNivel}` : "activas"}</p>
          </div>
        ) : (
          filtradas.map((a) => <AlertaCard key={a.id} alerta={a} puedeArchivar={puedeArchivar} />)
        )}
      </div>

      <HistorialAlertas historial={historial} />
    </div>
  )
}
