"use client"

import { Fragment, useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle2, XCircle, Clock, AlertTriangle, Info, Printer, X } from "lucide-react"
import { cn } from "@/lib/utils"
import type { AsignacionAud, EstadoLinea, FacturaClasif, ResultadoAuditoria } from "@/lib/auditoria/calculo"
import { AsignacionesEditor, lineasParaGuardar, type LineaEditor } from "@/components/facturas/asignaciones-editor"
import { guardarAsignacionesFactura } from "./actions"

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })

const ETIQUETA_ESTADO: Record<EstadoLinea, { texto: string; clase: string }> = {
  cuadra: { texto: "Cuadra", clase: "bg-emerald-100 text-emerald-700" },
  en_curso: { texto: "Por facturar", clase: "bg-blue-100 text-blue-700" },
  sin_facturar: { texto: "Falta facturar", clase: "bg-amber-100 text-amber-700" },
  sobrefacturado: { texto: "Facturado de más", clase: "bg-red-100 text-red-700" },
  sin_asignar: { texto: "Sin clasificar", clase: "bg-slate-200 text-slate-700" },
  en_borrador: { texto: "En borrador (por aprobar)", clase: "bg-violet-100 text-violet-700" },
}

const ETIQUETA_TIPO: Record<FacturaClasif["tipo"], string> = {
  anticipo: "Anticipo del contrato",
  anticipo_co: "Anticipo de Change Order",
  estimacion: "Estimación por avance",
  manual: "Factura manual",
}

export function AuditoriaClient({
  proyectoId,
  proyectoNombre,
  proyectoCodigo,
  resultado,
  asignaciones,
  generadoEn,
}: {
  proyectoId: string
  proyectoNombre: string
  proyectoCodigo: string
  resultado: ResultadoAuditoria
  asignaciones: AsignacionAud[]
  generadoEn: string
}) {
  const [editando, setEditando] = useState<FacturaClasif | null>(null)
  const t = resultado.totales

  const grupos = useMemo(() => {
    const m = new Map<string, typeof resultado.lineas>()
    for (const l of resultado.lineas) m.set(l.grupo, [...(m.get(l.grupo) ?? []), l])
    return [...m.entries()]
  }, [resultado])

  const banner = {
    cuadra: { icon: CheckCircle2, clase: "bg-emerald-50 border-emerald-300 text-emerald-800", titulo: "CUADRA", sub: "Lo contratado coincide con lo facturado y no hay anticipo pendiente." },
    no_cuadra: { icon: XCircle, clase: "bg-red-50 border-red-300 text-red-800", titulo: "NO CUADRA", sub: `Hay ${resultado.hallazgos.filter((h) => h.nivel === "error").length} diferencia(s) por resolver (abajo).` },
    en_curso: { icon: Clock, clase: "bg-blue-50 border-blue-300 text-blue-800", titulo: "OBRA EN CURSO", sub: "Auditoría parcial: no hay diferencias, pero la obra aún no termina. Se marcará CUADRA al completar el proyecto." },
  }[resultado.veredicto]
  const BannerIcon = banner.icon

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl">
      {/* Veredicto */}
      <div className={cn("rounded-xl border-2 p-5 flex items-start gap-4", banner.clase)}>
        <BannerIcon className="h-9 w-9 flex-shrink-0" />
        <div className="flex-1">
          <p className="text-2xl font-bold tracking-wide">{banner.titulo}</p>
          <p className="text-sm mt-1">{banner.sub}</p>
          <p className="text-xs mt-2 opacity-70">
            {proyectoCodigo} · {proyectoNombre} · generada {new Date(generadoEn).toLocaleString("es-MX")}
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="print:hidden inline-flex items-center gap-1.5 rounded-lg bg-white/70 hover:bg-white px-3 py-1.5 text-xs font-medium"
        >
          <Printer className="h-4 w-4" /> Imprimir / PDF
        </button>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi titulo="Contratado" valor={t.contratado} nota="Presupuesto + Change Orders" />
        <Kpi titulo="Valor facturado" valor={t.valorFacturado} nota="Trabajo reconocido en facturas" />
        <Kpi titulo="Diferencia" valor={t.diferencia} nota="Contratado − facturado" destacar={Math.abs(t.diferencia) > 1} />
        <Kpi titulo="Cobrado" valor={t.cobrado} nota={`Por cobrar: ${usd(t.porCobrar)}`} />
      </div>

      {/* Hallazgos */}
      {resultado.hallazgos.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-slate-700 mb-2">Hallazgos</h2>
          <div className="space-y-2">
            {resultado.hallazgos.map((h, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2 rounded-lg border px-3 py-2 text-sm",
                  h.nivel === "error" && "bg-red-50 border-red-200 text-red-800",
                  h.nivel === "aviso" && "bg-amber-50 border-amber-200 text-amber-800",
                  h.nivel === "info" && "bg-slate-50 border-slate-200 text-slate-700"
                )}
              >
                {h.nivel === "info" ? <Info className="h-4 w-4 mt-0.5 flex-shrink-0" /> : <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />}
                <span>{h.texto}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Contratado vs facturado */}
      <section>
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Contratado vs. facturado, línea por línea</h2>
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                <th className="text-left px-3 py-2 font-medium">Concepto</th>
                <th className="text-right px-3 py-2 font-medium">Avance</th>
                <th className="text-right px-3 py-2 font-medium">Contratado</th>
                <th className="text-right px-3 py-2 font-medium">Facturado</th>
                <th className="text-left px-3 py-2 font-medium">Cobrado en factura(s)</th>
                <th className="text-right px-3 py-2 font-medium">Diferencia</th>
                <th className="text-left px-3 py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {grupos.map(([grupo, lineas]) => (
                <Fragment key={grupo}>
                  <tr className="bg-slate-100">
                    <td colSpan={2} className="px-3 py-1.5 text-xs font-semibold text-slate-700">{grupo}</td>
                    <td className="px-3 py-1.5 text-right text-xs font-semibold">{usd(lineas.reduce((s, l) => s + l.contratado, 0))}</td>
                    <td className="px-3 py-1.5 text-right text-xs font-semibold">{usd(lineas.reduce((s, l) => s + l.facturado, 0))}</td>
                    <td />
                    <td className="px-3 py-1.5 text-right text-xs font-semibold">{usd(lineas.reduce((s, l) => s + l.diferencia, 0))}</td>
                    <td />
                  </tr>
                  {lineas.map((l) => (
                    <tr key={l.clave} className="border-b border-slate-100">
                      <td className="px-3 py-1.5 text-slate-700">
                        {l.codigo && <span className="text-slate-400 mr-1">{l.codigo}</span>}
                        {l.nombre}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500">{l.avancePct != null ? `${Math.round(l.avancePct)}%` : "—"}</td>
                      <td className="px-3 py-1.5 text-right">{usd(l.contratado)}</td>
                      <td className="px-3 py-1.5 text-right">{usd(l.facturado)}</td>
                      <td className="px-3 py-1.5 text-xs text-slate-600">
                        {l.referencias.length > 0 || l.referenciasBorrador.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {l.referencias.map((r) => (
                              <span key={r} className="bg-slate-100 rounded px-1.5 py-0.5 whitespace-nowrap">{r}</span>
                            ))}
                            {l.referenciasBorrador.map((r) => (
                              <span key={`b-${r}`} className="bg-violet-50 text-violet-700 rounded px-1.5 py-0.5 whitespace-nowrap" title={`Borrador: ${usd(l.enBorrador)}`}>
                                {r} (borrador)
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={cn("px-3 py-1.5 text-right", Math.abs(l.diferencia) > 1 && "font-medium", l.diferencia > 1 && "text-red-600", l.diferencia < -1 && "text-amber-600")}>
                        {usd(l.diferencia)}
                      </td>
                      <td className="px-3 py-1.5">
                        <span className={cn("text-[11px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap", ETIQUETA_ESTADO[l.estado].clase)}>
                          {ETIQUETA_ESTADO[l.estado].texto}
                        </span>
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className="px-3 py-2" colSpan={2}>Total</td>
                <td className="px-3 py-2 text-right">{usd(resultado.lineas.reduce((s, l) => s + l.contratado, 0))}</td>
                <td className="px-3 py-2 text-right">{usd(t.valorFacturado)}</td>
                <td />
                <td className="px-3 py-2 text-right">{usd(resultado.lineas.reduce((s, l) => s + l.diferencia, 0))}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Anticipo */}
      <section>
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Conciliación del anticipo</h2>
        <div className="grid grid-cols-3 gap-3">
          <Kpi titulo="Anticipo cobrado" valor={t.anticipos} nota="Contrato + Change Orders" />
          <Kpi titulo="Anticipo amortizado" valor={t.amortizado} nota="Descontado en estimaciones y saldos" />
          <Kpi titulo="Saldo por amortizar" valor={t.saldoAnticipo} nota="Debe ser $0 al terminar" destacar={Math.abs(t.saldoAnticipo) > 1} />
        </div>
      </section>

      {/* Facturas */}
      <section>
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Facturas emitidas</h2>
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                <th className="text-left px-3 py-2 font-medium">Factura</th>
                <th className="text-left px-3 py-2 font-medium">Tipo</th>
                <th className="text-right px-3 py-2 font-medium">Monto</th>
                <th className="text-right px-3 py-2 font-medium">Amortiz. anticipo</th>
                <th className="text-right px-3 py-2 font-medium">Cobrado</th>
                <th className="text-left px-3 py-2 font-medium">Estado</th>
                <th className="print:hidden" />
              </tr>
            </thead>
            <tbody>
              {resultado.facturas.map((f) => (
                <tr key={f.id} className="border-b border-slate-100">
                  <td className="px-3 py-1.5">
                    <p className="text-slate-800">{f.numero ?? "(sin número)"}</p>
                    {f.descripcion && <p className="text-[11px] text-slate-400 truncate max-w-xs">{f.descripcion}</p>}
                  </td>
                  <td className="px-3 py-1.5 text-slate-600">{ETIQUETA_TIPO[f.tipo]}</td>
                  <td className="px-3 py-1.5 text-right">{usd(f.monto)}</td>
                  <td className="px-3 py-1.5 text-right text-slate-500">{f.amortizacion > 0 ? usd(f.amortizacion) : "—"}</td>
                  <td className="px-3 py-1.5 text-right">{usd(f.cobrado)}</td>
                  <td className="px-3 py-1.5 text-slate-500 capitalize">{f.estado.replace(/_/g, " ")}</td>
                  <td className="px-3 py-1.5 text-right print:hidden">
                    {f.tipo === "manual" && (
                      <button
                        onClick={() => setEditando(f)}
                        className={cn("text-xs font-medium", f.sinCobertura ? "text-red-600 hover:text-red-800" : "text-blue-600 hover:text-blue-800")}
                      >
                        {f.sinCobertura ? "Asignar qué cubre" : `Cubre ${usd(f.asignado)} · editar`}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className="px-3 py-2" colSpan={2}>Total</td>
                <td className="px-3 py-2 text-right">{usd(t.facturadoDinero)}</td>
                <td className="px-3 py-2 text-right">{usd(resultado.facturas.reduce((s, f) => s + f.amortizacion, 0))}</td>
                <td className="px-3 py-2 text-right">{usd(t.cobrado)}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">
          “Valor facturado” es el valor del trabajo reconocido (antes de restar el anticipo); “Monto” es lo que realmente
          se cobra en cada factura. Las estimaciones en borrador no cuentan hasta que se aprueban.
        </p>
      </section>

      {editando && (
        <ModalAsignar
          proyectoId={proyectoId}
          factura={editando}
          existentes={asignaciones.filter((a) => a.factura_id === editando.id)}
          onClose={() => setEditando(null)}
        />
      )}
    </div>
  )
}

function Kpi({ titulo, valor, nota, destacar }: { titulo: string; valor: number; nota?: string; destacar?: boolean }) {
  return (
    <div className={cn("bg-white border rounded-xl p-4", destacar ? "border-red-300" : "border-slate-200")}>
      <p className="text-xs text-slate-500">{titulo}</p>
      <p className={cn("text-xl font-bold mt-1", destacar ? "text-red-600" : "text-slate-900")}>{usd(valor)}</p>
      {nota && <p className="text-[11px] text-slate-400 mt-1">{nota}</p>}
    </div>
  )
}

function ModalAsignar({
  proyectoId,
  factura,
  existentes,
  onClose,
}: {
  proyectoId: string
  factura: FacturaClasif
  existentes: AsignacionAud[]
  onClose: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [lineas, setLineas] = useState<LineaEditor[]>(
    existentes.length > 0
      ? existentes.map((a) => ({
          clave:
            a.tipo === "actividad" ? `act:${a.actividad_id}`
            : a.tipo === "change_order" ? `co:${a.change_order_id}`
            : a.tipo === "indirectos" ? "ind"
            : a.tipo === "utilidad" ? "util"
            : "otro",
          valor: String(a.valor_trabajo),
        }))
      : [{ clave: "", valor: "" }]
  )

  const guardar = () => {
    setError("")
    start(async () => {
      const r = await guardarAsignacionesFactura(factura.id, lineasParaGuardar(lineas))
      if (r.error) setError(r.error)
      else {
        onClose()
        router.refresh()
      }
    })
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget && !pending) onClose() }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl p-6 relative max-h-[90vh] overflow-y-auto">
        <button className="absolute right-4 top-4 text-slate-400 hover:text-slate-600" onClick={onClose} disabled={pending}>
          <X className="h-5 w-5" />
        </button>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">¿Qué cubre esta factura?</h3>
        <p className="text-sm text-slate-500 mb-4">
          {factura.numero ?? "(sin número)"} · cobra {usd(factura.monto)}
          {factura.descripcion ? ` · ${factura.descripcion}` : ""}
        </p>
        <AsignacionesEditor proyectoId={proyectoId} lineas={lineas} onChange={setLineas} montoFactura={factura.monto} />
        {error && <div className="mt-3 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-600">{error}</div>}
        <div className="flex gap-3 pt-4">
          <button onClick={onClose} disabled={pending} className="flex-1 border border-slate-200 rounded-lg py-2 text-sm hover:bg-slate-50">Cancelar</button>
          <button onClick={guardar} disabled={pending} className="flex-1 bg-slate-900 text-white rounded-lg py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-60">
            {pending ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  )
}
