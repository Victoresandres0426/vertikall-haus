"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Plus, Trash2, Paperclip, X, Loader2, FileText } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { guardarFacturaSub, eliminarFacturaSub } from "./actions"

export type ContratoSub = { id: string; alcance: string; monto_contrato: number; facturado: number }
export type FacturaSub = {
  id: string
  subcontrato_id: string
  alcance: string
  numero: string
  fecha: string
  descripcion: string | null
  monto_bruto: number
  retencion_monto: number
  monto_neto: number
  pagado_total: number
  estado: "borrador" | "enviada" | "aprobada" | "rechazada" | "pagada_parcial" | "pagada"
  motivo_rechazo: string | null
  archivo_path: string | null
  archivo_nombre: string | null
  lineas: { concepto: string; monto: number }[]
}

const L = {
  es: {
    nueva: "Nueva factura", sinContratos: "No tienes contratos activos en este proyecto. Contacta al administrador.",
    sinFacturas: "Todavía no has enviado facturas.", contrato: "Contrato", numero: "Número de factura", fecha: "Fecha",
    desc: "Descripción (opcional)", conceptos: "Conceptos", concepto: "Concepto", monto: "Monto ($)", agregar: "Agregar concepto",
    total: "Total", adjunto: "Adjuntar tu factura (PDF o foto)", guardar: "Guardar borrador", enviar: "Enviar factura",
    cancelar: "Cancelar", editar: "Editar", borrar: "Borrar", ver: "Ver archivo", contratado: "Contratado", facturado: "Facturado",
    pagado: "Pagado", retenido: "Retenido", motivo: "Motivo del rechazo", confirmarBorrar: "¿Borrar esta factura?",
    sinCompania: "Tu cuenta aún no está ligada a una compañía. Pídele al administrador que la configure.",
    estados: { borrador: "Borrador", enviada: "Enviada", aprobada: "Aprobada", rechazada: "Rechazada", pagada_parcial: "Pago parcial", pagada: "Pagada" },
    corregir: "Corrige y vuelve a enviar", porCobrar: "Por cobrar",
  },
  en: {
    nueva: "New invoice", sinContratos: "You have no active contracts on this project. Contact the administrator.",
    sinFacturas: "You haven't sent any invoices yet.", contrato: "Contract", numero: "Invoice number", fecha: "Date",
    desc: "Description (optional)", conceptos: "Line items", concepto: "Item", monto: "Amount ($)", agregar: "Add item",
    total: "Total", adjunto: "Attach your invoice (PDF or photo)", guardar: "Save draft", enviar: "Send invoice",
    cancelar: "Cancel", editar: "Edit", borrar: "Delete", ver: "View file", contratado: "Contracted", facturado: "Invoiced",
    pagado: "Paid", retenido: "Retained", motivo: "Rejection reason", confirmarBorrar: "Delete this invoice?",
    sinCompania: "Your account isn't linked to a company yet. Ask the administrator to set it up.",
    estados: { borrador: "Draft", enviada: "Sent", aprobada: "Approved", rechazada: "Rejected", pagada_parcial: "Partially paid", pagada: "Paid" },
    corregir: "Fix and send again", porCobrar: "Pending",
  },
}

const COLOR: Record<string, string> = {
  borrador: "bg-slate-100 text-slate-600",
  enviada: "bg-blue-100 text-blue-700",
  aprobada: "bg-emerald-100 text-emerald-700",
  rechazada: "bg-red-100 text-red-700",
  pagada_parcial: "bg-amber-100 text-amber-700",
  pagada: "bg-emerald-600 text-white",
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 })

export function FacturasSubcontratista({
  subcontratistaId,
  contratos,
  facturas,
  en,
}: {
  subcontratistaId: string | null
  contratos: ContratoSub[]
  facturas: FacturaSub[]
  en: boolean
}) {
  const t = en ? L.en : L.es
  const router = useRouter()
  const [editando, setEditando] = useState<FacturaSub | "nueva" | null>(null)
  const [error, setError] = useState("")
  const [isPending, startTransition] = useTransition()

  const abrirArchivo = async (path: string) => {
    const supabase = createClient()
    const { data } = await supabase.storage.from("subcontratista-facturas").createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, "_blank")
  }

  const borrar = (f: FacturaSub) => {
    if (!confirm(t.confirmarBorrar)) return
    startTransition(async () => {
      const res = await eliminarFacturaSub(f.id)
      if (res.error) setError(res.error)
      else router.refresh()
    })
  }

  if (!subcontratistaId) {
    return <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-5">{t.sinCompania}</p>
  }

  return (
    <div className="space-y-4">
      {contratos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {contratos.map((c) => (
            <div key={c.id} className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-sm font-medium text-slate-800 truncate">{c.alcance}</p>
              <p className="text-xs text-slate-400 mt-1">
                {t.contratado}: {money(c.monto_contrato)} · {t.facturado}: {money(c.facturado)}
              </p>
            </div>
          ))}
        </div>
      )}

      {contratos.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-xl p-5">{t.sinContratos}</p>
      ) : (
        <button
          onClick={() => { setError(""); setEditando("nueva") }}
          className="inline-flex items-center gap-1.5 bg-[#3B72D8] text-white text-sm font-medium px-4 py-2 rounded-lg hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> {t.nueva}
        </button>
      )}

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>}

      {facturas.length === 0 ? (
        contratos.length > 0 && <p className="text-sm text-slate-400 bg-white border border-slate-200 rounded-xl p-5">{t.sinFacturas}</p>
      ) : (
        <div className="space-y-3">
          {facturas.map((f) => (
            <div key={f.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">#{f.numero}</p>
                  <p className="text-xs text-slate-400 truncate">{f.alcance} · {f.fecha}</p>
                </div>
                <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${COLOR[f.estado]}`}>{t.estados[f.estado]}</span>
              </div>

              {f.lineas.length > 0 && (
                <ul className="text-xs text-slate-600 divide-y divide-slate-50">
                  {f.lineas.map((l, i) => (
                    <li key={i} className="flex justify-between py-1"><span>{l.concepto}</span><span>{money(l.monto)}</span></li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
                <span>{t.total}: <b className="text-slate-800">{money(f.monto_bruto)}</b></span>
                {f.retencion_monto > 0 && <span>{t.retenido}: {money(f.retencion_monto)}</span>}
                {f.pagado_total > 0 && <span>{t.pagado}: <b className="text-emerald-700">{money(f.pagado_total)}</b></span>}
                {["aprobada", "pagada_parcial"].includes(f.estado) && <span>{t.porCobrar}: <b>{money(Math.max(0, f.monto_neto - f.pagado_total))}</b></span>}
              </div>

              {f.estado === "rechazada" && f.motivo_rechazo && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
                  <b>{t.motivo}:</b> {f.motivo_rechazo}
                </p>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                {f.archivo_path && (
                  <button onClick={() => abrirArchivo(f.archivo_path!)} className="inline-flex items-center gap-1 text-xs text-[#3B72D8] hover:underline">
                    <FileText className="h-3.5 w-3.5" /> {t.ver}
                  </button>
                )}
                {(f.estado === "borrador" || f.estado === "rechazada") && (
                  <>
                    <button onClick={() => { setError(""); setEditando(f) }} className="text-xs text-slate-600 hover:underline">
                      {f.estado === "rechazada" ? t.corregir : t.editar}
                    </button>
                    <button onClick={() => borrar(f)} disabled={isPending} className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline">
                      <Trash2 className="h-3.5 w-3.5" /> {t.borrar}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editando && (
        <FormularioFactura
          subcontratistaId={subcontratistaId}
          contratos={contratos}
          factura={editando === "nueva" ? null : editando}
          en={en}
          onClose={() => setEditando(null)}
          onGuardada={() => { setEditando(null); router.refresh() }}
        />
      )}
    </div>
  )
}

function FormularioFactura({
  subcontratistaId,
  contratos,
  factura,
  en,
  onClose,
  onGuardada,
}: {
  subcontratistaId: string
  contratos: ContratoSub[]
  factura: FacturaSub | null
  en: boolean
  onClose: () => void
  onGuardada: () => void
}) {
  const t = en ? L.en : L.es
  const [subcontratoId, setSubcontratoId] = useState(factura?.subcontrato_id ?? contratos[0]?.id ?? "")
  const [numero, setNumero] = useState(factura?.numero ?? "")
  const [fecha, setFecha] = useState(factura?.fecha ?? new Date().toISOString().slice(0, 10))
  const [descripcion, setDescripcion] = useState(factura?.descripcion ?? "")
  const [lineas, setLineas] = useState<{ concepto: string; monto: string }[]>(
    factura?.lineas.length ? factura.lineas.map((l) => ({ concepto: l.concepto, monto: String(l.monto) })) : [{ concepto: "", monto: "" }]
  )
  const [archivo, setArchivo] = useState<File | null>(null)
  const [error, setError] = useState("")
  const [guardando, setGuardando] = useState(false)

  const total = lineas.reduce((s, l) => s + (parseFloat(l.monto) || 0), 0)
  const setLinea = (i: number, patch: Partial<{ concepto: string; monto: string }>) =>
    setLineas((prev) => prev.map((l, k) => (k === i ? { ...l, ...patch } : l)))

  const enviar = async (enviarYa: boolean) => {
    setError("")
    setGuardando(true)
    try {
      let archivoPath: string | null = null
      let archivoNombre: string | null = null
      if (archivo) {
        const limpio = archivo.name.replace(/[^a-zA-Z0-9._-]/g, "_")
        archivoPath = `${subcontratistaId}/${Date.now()}_${limpio}`
        const supabase = createClient()
        const { error: upErr } = await supabase.storage.from("subcontratista-facturas").upload(archivoPath, archivo)
        if (upErr) throw new Error(`${en ? "Could not upload the file" : "No se pudo subir el archivo"}: ${upErr.message}`)
        archivoNombre = archivo.name
      }
      const res = await guardarFacturaSub({
        facturaId: factura?.id ?? null,
        subcontratoId,
        numero,
        fecha,
        descripcion,
        lineas: lineas.filter((l) => l.concepto.trim() || l.monto).map((l) => ({ concepto: l.concepto, monto: parseFloat(l.monto) || 0 })),
        archivoPath,
        archivoNombre,
        enviar: enviarYa,
      })
      if (res.error) throw new Error(res.error)
      onGuardada()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setGuardando(false)
    }
  }

  const inputCls = "w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B72D8]"

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !guardando) onClose() }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-5 max-h-[92vh] overflow-y-auto relative">
        <button onClick={onClose} disabled={guardando} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600"><X className="h-5 w-5" /></button>
        <h3 className="text-base font-semibold text-slate-900 mb-4">{factura ? `${t.editar} #${factura.numero}` : t.nueva}</h3>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t.contrato}</label>
            <select value={subcontratoId} onChange={(e) => setSubcontratoId(e.target.value)} className={inputCls}>
              {contratos.map((c) => <option key={c.id} value={c.id}>{c.alcance.slice(0, 80)}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.numero}</label>
              <input value={numero} onChange={(e) => setNumero(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.fecha}</label>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t.desc}</label>
            <textarea rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={`${inputCls} resize-none`} />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t.conceptos}</label>
            <div className="space-y-2">
              {lineas.map((l, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input value={l.concepto} onChange={(e) => setLinea(i, { concepto: e.target.value })} placeholder={t.concepto} className={`${inputCls} flex-1 min-w-0`} />
                  <input type="number" step="0.01" min="0" value={l.monto} onChange={(e) => setLinea(i, { monto: e.target.value })} placeholder={t.monto} className={`${inputCls} w-28`} />
                  {lineas.length > 1 && (
                    <button type="button" onClick={() => setLineas((p) => p.filter((_, k) => k !== i))} className="text-slate-400 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setLineas((p) => [...p, { concepto: "", monto: "" }])} className="mt-2 inline-flex items-center gap-1 text-xs text-[#3B72D8]">
              <Plus className="h-3.5 w-3.5" /> {t.agregar}
            </button>
            <p className="text-sm font-semibold text-slate-900 mt-2 text-right">{t.total}: {money(total)}</p>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 border border-dashed border-slate-300 rounded-lg px-3 py-3 cursor-pointer hover:bg-slate-50">
              <Paperclip className="h-4 w-4" />
              <span className="truncate">{archivo ? archivo.name : factura?.archivo_nombre ? `${factura.archivo_nombre} (${en ? "replace" : "reemplazar"})` : t.adjunto}</span>
              <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
            </label>
          </div>

          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>}

          <div className="flex gap-3 pt-1">
            <button onClick={() => enviar(false)} disabled={guardando} className="flex-1 border border-slate-300 rounded-lg py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">{t.guardar}</button>
            <button onClick={() => enviar(true)} disabled={guardando} className="flex-1 bg-[#3B72D8] text-white rounded-lg py-2 text-sm font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {guardando && <Loader2 className="h-4 w-4 animate-spin" />} {t.enviar}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
