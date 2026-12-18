"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { X, Loader2, Paperclip, FileText, Trash2, Plus } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import {
  cargarFacturasContrato,
  crearFacturaRecibida,
  aprobarFacturaSub,
  rechazarFacturaSub,
  registrarPagoSub,
  eliminarPagoSub,
  liberarRetencionSub,
  eliminarFacturaSubGestion,
  type DatosFacturasContrato,
  type FacturaSubGestion,
} from "./facturas-actions"
import { cn } from "@/lib/utils"

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 })
const hoy = () => new Date().toISOString().slice(0, 10)

const ESTADO: Record<string, { label: string; cls: string }> = {
  borrador: { label: "Borrador (del subcontratista)", cls: "bg-slate-100 text-slate-600" },
  enviada: { label: "Por aprobar", cls: "bg-blue-100 text-blue-700" },
  aprobada: { label: "Aprobada", cls: "bg-emerald-100 text-emerald-700" },
  rechazada: { label: "Rechazada", cls: "bg-red-100 text-red-700" },
  pagada_parcial: { label: "Pago parcial", cls: "bg-amber-100 text-amber-700" },
  pagada: { label: "Pagada", cls: "bg-emerald-600 text-white" },
}

const inputCls = "w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"

export function FacturasContratoModal({
  subcontratoId,
  titulo,
  onClose,
  onCambio,
}: {
  subcontratoId: string
  titulo: string
  onClose: () => void
  onCambio: () => void
}) {
  const [datos, setDatos] = useState<DatosFacturasContrato | null>(null)
  const [error, setError] = useState("")
  const [cargando, setCargando] = useState(true)
  const [isPending, startTransition] = useTransition()
  const [subiendoForm, setSubiendoForm] = useState(false)
  const [mostrarSubir, setMostrarSubir] = useState(false)

  // onCambio se guarda en una ref para no re-disparar la carga cuando el
  // padre se vuelve a renderizar (router.refresh crea una función nueva).
  const onCambioRef = useRef(onCambio)
  useEffect(() => { onCambioRef.current = onCambio }, [onCambio])

  const recargar = useCallback(async (avisar = false) => {
    const res = await cargarFacturasContrato(subcontratoId)
    if (res.error) setError(res.error)
    else if (res.datos) { setDatos(res.datos); setError("") }
    setCargando(false)
    if (avisar) onCambioRef.current()
  }, [subcontratoId])

  useEffect(() => { void recargar() }, [recargar])

  const ejecutar = (fn: () => Promise<{ error?: string }>) => {
    setError("")
    startTransition(async () => {
      const res = await fn()
      if (res.error) setError(res.error)
      else await recargar(true)
    })
  }

  const verArchivo = async (path: string) => {
    const supabase = createClient()
    const { data } = await supabase.storage.from("subcontratista-facturas").createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, "_blank")
    else setError("No se pudo abrir el archivo.")
  }

  const r = datos?.resumen

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget && !isPending) onClose() }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto p-6 relative">
        <button onClick={onClose} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600"><X className="h-5 w-5" /></button>
        <h3 className="text-lg font-semibold text-slate-900">Facturas y pagos</h3>
        <p className="text-xs text-slate-500 mb-4">{titulo}</p>

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">{error}</p>}
        {cargando && <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>}

        {datos && r && (
          <>
            {/* Resumen del contrato */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
              <Tarjeta label="Contratado" valor={money(r.contratado)} />
              <Tarjeta label="Facturado (aprobado)" valor={money(r.facturado)} sub={r.por_aprobar > 0 ? `+ ${money(r.por_aprobar)} por aprobar` : undefined} />
              <Tarjeta label="Pagado" valor={money(r.pagado)} />
              <Tarjeta label="Por pagar" valor={money(r.por_pagar)} destacar={r.por_pagar > 0} />
              <Tarjeta label="Sin facturar" valor={money(r.sin_facturar)} alerta={r.sin_facturar < 0} sub={r.sin_facturar < 0 ? "Facturado supera el contrato" : undefined} />
              <Tarjeta label={`Retenido${datos.retencion_pct ? ` (${datos.retencion_pct}%)` : ""}`} valor={money(r.retenido)} />
              <Tarjeta label="Retención liberada" valor={money(r.retencion_liberada)} />
              <Tarjeta label="Retención pendiente" valor={money(r.retenido - r.retencion_liberada)} destacar={r.retenido - r.retencion_liberada > 0} />
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              <button onClick={() => setMostrarSubir((v) => !v)} className="inline-flex items-center gap-1.5 text-sm font-medium bg-slate-900 text-white px-3 py-1.5 rounded-lg hover:bg-slate-700">
                <Plus className="h-4 w-4" /> Subir factura recibida
              </button>
            </div>

            {mostrarSubir && (
              <FormFacturaRecibida
                subcontratoId={subcontratoId}
                subcontratistaId={datos.subcontratista_id}
                retencionDefecto={datos.retencion_pct}
                subiendo={subiendoForm}
                setSubiendo={setSubiendoForm}
                onError={setError}
                onGuardada={() => { setMostrarSubir(false); void recargar(true) }}
              />
            )}

            {/* Facturas */}
            <div className="space-y-3">
              {datos.facturas.length === 0 && <p className="text-sm text-slate-400 italic">Aún no hay facturas en este contrato.</p>}
              {datos.facturas.map((f) => (
                <TarjetaFactura
                  key={f.id}
                  f={f}
                  pagos={datos.pagos.filter((p) => p.factura_id === f.id)}
                  retencionDefecto={datos.retencion_pct}
                  deshabilitado={isPending}
                  onVerArchivo={verArchivo}
                  onAprobar={(pct) => ejecutar(() => aprobarFacturaSub(f.id, pct))}
                  onRechazar={(motivo) => ejecutar(() => rechazarFacturaSub(f.id, motivo))}
                  onPagar={(p) => ejecutar(() => registrarPagoSub({ facturaId: f.id, ...p }))}
                  onBorrarPago={(id) => ejecutar(() => eliminarPagoSub(id))}
                  onBorrar={() => { if (confirm(`¿Borrar la factura ${f.numero}?`)) ejecutar(() => eliminarFacturaSubGestion(f.id)) }}
                />
              ))}
            </div>

            {/* Liberación de retención */}
            {r.retenido - r.retencion_liberada > 0.004 && (
              <LiberarRetencion
                pendiente={r.retenido - r.retencion_liberada}
                deshabilitado={isPending}
                onLiberar={(p) => ejecutar(() => liberarRetencionSub({ subcontratoId, ...p }))}
              />
            )}
            {datos.pagos.filter((p) => p.tipo === "liberacion_retencion").length > 0 && (
              <ul className="mt-3 text-xs text-slate-500 space-y-1">
                {datos.pagos.filter((p) => p.tipo === "liberacion_retencion").map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    Retención liberada {p.fecha}: <b>{money(p.monto)}</b>{p.metodo ? ` · ${p.metodo}` : ""}
                    <button onClick={() => { if (confirm("¿Borrar esta liberación?")) ejecutar(() => eliminarPagoSub(p.id)) }} className="text-slate-300 hover:text-red-500"><Trash2 className="h-3 w-3" /></button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Tarjeta({ label, valor, sub, destacar, alerta }: { label: string; valor: string; sub?: string; destacar?: boolean; alerta?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-2.5", alerta ? "border-red-200 bg-red-50" : destacar ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50")}>
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-900">{valor}</p>
      {sub && <p className={cn("text-[10px]", alerta ? "text-red-600" : "text-slate-400")}>{sub}</p>}
    </div>
  )
}

function TarjetaFactura({
  f, pagos, retencionDefecto, deshabilitado, onVerArchivo, onAprobar, onRechazar, onPagar, onBorrarPago, onBorrar,
}: {
  f: FacturaSubGestion
  pagos: { id: string; fecha: string; monto: number; metodo: string | null; referencia: string | null }[]
  retencionDefecto: number
  deshabilitado: boolean
  onVerArchivo: (path: string) => void
  onAprobar: (pct: number) => void
  onRechazar: (motivo: string) => void
  onPagar: (p: { monto: number; fecha: string; metodo: string; referencia: string; notas: string }) => void
  onBorrarPago: (id: string) => void
  onBorrar: () => void
}) {
  const [retPct, setRetPct] = useState(String(retencionDefecto))
  const [pagando, setPagando] = useState(false)
  const saldo = Math.max(0, f.monto_neto - f.pagado_total)
  const [monto, setMonto] = useState(saldo.toFixed(2))
  const [fecha, setFecha] = useState(hoy())
  const [metodo, setMetodo] = useState("")
  const [referencia, setReferencia] = useState("")

  return (
    <div className="border border-slate-200 rounded-xl p-4 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">
            #{f.numero} <span className="text-xs font-normal text-slate-400">· {f.fecha} · {f.origen === "manual" ? "subida por ti" : "del portal"}</span>
          </p>
          {f.descripcion && <p className="text-xs text-slate-500">{f.descripcion}</p>}
        </div>
        <span className={cn("text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0", ESTADO[f.estado]?.cls)}>{ESTADO[f.estado]?.label}</span>
      </div>

      {f.lineas.length > 0 && (
        <ul className="text-xs text-slate-600 divide-y divide-slate-50">
          {f.lineas.map((l, i) => <li key={i} className="flex justify-between py-0.5"><span>{l.concepto}</span><span>{money(l.monto)}</span></li>)}
        </ul>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
        <span>Total: <b className="text-slate-800">{money(f.monto_bruto)}</b></span>
        {f.retencion_monto > 0 && <span>Retención {f.retencion_pct}%: {money(f.retencion_monto)}</span>}
        {["aprobada", "pagada_parcial", "pagada"].includes(f.estado) && <span>A pagar: <b>{money(f.monto_neto)}</b></span>}
        {f.pagado_total > 0 && <span>Pagado: <b className="text-emerald-700">{money(f.pagado_total)}</b></span>}
        {["aprobada", "pagada_parcial"].includes(f.estado) && <span>Saldo: <b className="text-amber-700">{money(saldo)}</b></span>}
      </div>

      {f.estado === "rechazada" && f.motivo_rechazo && <p className="text-xs text-red-700 bg-red-50 rounded-lg p-2">Motivo: {f.motivo_rechazo}</p>}

      {pagos.length > 0 && (
        <ul className="text-xs text-slate-500 space-y-0.5">
          {pagos.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              Pago {p.fecha}: <b>{money(p.monto)}</b>{p.metodo ? ` · ${p.metodo}` : ""}{p.referencia ? ` · ${p.referencia}` : ""}
              <button disabled={deshabilitado} onClick={() => { if (confirm("¿Borrar este pago?")) onBorrarPago(p.id) }} className="text-slate-300 hover:text-red-500"><Trash2 className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        {f.archivo_path && (
          <button onClick={() => onVerArchivo(f.archivo_path!)} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline">
            <FileText className="h-3.5 w-3.5" /> Ver archivo
          </button>
        )}

        {f.estado === "enviada" && (
          <>
            <label className="text-xs text-slate-500 flex items-center gap-1">
              Retención %
              <input type="number" min="0" max="99.99" step="0.01" value={retPct} onChange={(e) => setRetPct(e.target.value)} className="w-16 border border-slate-200 rounded px-1.5 py-0.5 text-xs" />
            </label>
            <button disabled={deshabilitado} onClick={() => onAprobar(parseFloat(retPct) || 0)} className="text-xs font-medium bg-emerald-600 text-white px-3 py-1 rounded-lg hover:bg-emerald-700 disabled:opacity-50">Aprobar</button>
            <button disabled={deshabilitado} onClick={() => { const m = prompt("Motivo del rechazo (lo verá el subcontratista):"); if (m) onRechazar(m) }} className="text-xs font-medium border border-red-300 text-red-600 px-3 py-1 rounded-lg hover:bg-red-50 disabled:opacity-50">Rechazar</button>
          </>
        )}

        {["aprobada", "pagada_parcial"].includes(f.estado) && !pagando && (
          <button onClick={() => { setMonto(saldo.toFixed(2)); setPagando(true) }} className="text-xs font-medium bg-slate-900 text-white px-3 py-1 rounded-lg hover:bg-slate-700">Registrar pago</button>
        )}

        {f.pagado_total === 0 && (
          <button disabled={deshabilitado} onClick={onBorrar} className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline disabled:opacity-50"><Trash2 className="h-3 w-3" /> Borrar</button>
        )}
      </div>

      {pagando && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <label className="text-[11px] text-slate-500">Monto<input type="number" step="0.01" min="0" value={monto} onChange={(e) => setMonto(e.target.value)} className={inputCls} /></label>
          <label className="text-[11px] text-slate-500">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputCls} /></label>
          <label className="text-[11px] text-slate-500">Método<input value={metodo} onChange={(e) => setMetodo(e.target.value)} placeholder="Zelle, cheque…" className={inputCls} /></label>
          <label className="text-[11px] text-slate-500">Referencia<input value={referencia} onChange={(e) => setReferencia(e.target.value)} className={inputCls} /></label>
          <div className="col-span-2 sm:col-span-4 flex gap-2">
            <button disabled={deshabilitado} onClick={() => { onPagar({ monto: parseFloat(monto) || 0, fecha, metodo, referencia, notas: "" }); setPagando(false) }} className="text-xs font-medium bg-emerald-600 text-white px-3 py-1.5 rounded-lg disabled:opacity-50">Guardar pago</button>
            <button onClick={() => setPagando(false)} className="text-xs text-slate-500 px-3 py-1.5">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}

function LiberarRetencion({
  pendiente, deshabilitado, onLiberar,
}: {
  pendiente: number
  deshabilitado: boolean
  onLiberar: (p: { monto: number; fecha: string; metodo: string; referencia: string }) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [monto, setMonto] = useState(pendiente.toFixed(2))
  const [fecha, setFecha] = useState(hoy())
  const [metodo, setMetodo] = useState("")
  const [referencia, setReferencia] = useState("")

  return (
    <div className="mt-4 border border-amber-200 bg-amber-50 rounded-xl p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-amber-900">Retención pendiente de liberar: <b>{money(pendiente)}</b></p>
        {!abierto && <button onClick={() => { setMonto(pendiente.toFixed(2)); setAbierto(true) }} className="text-xs font-medium bg-amber-600 text-white px-3 py-1 rounded-lg">Liberar retención</button>}
      </div>
      {abierto && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end mt-3">
          <label className="text-[11px] text-slate-600">Monto<input type="number" step="0.01" min="0" value={monto} onChange={(e) => setMonto(e.target.value)} className={inputCls} /></label>
          <label className="text-[11px] text-slate-600">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputCls} /></label>
          <label className="text-[11px] text-slate-600">Método<input value={metodo} onChange={(e) => setMetodo(e.target.value)} className={inputCls} /></label>
          <label className="text-[11px] text-slate-600">Referencia<input value={referencia} onChange={(e) => setReferencia(e.target.value)} className={inputCls} /></label>
          <div className="col-span-2 sm:col-span-4 flex gap-2">
            <button disabled={deshabilitado} onClick={() => { onLiberar({ monto: parseFloat(monto) || 0, fecha, metodo, referencia }); setAbierto(false) }} className="text-xs font-medium bg-amber-600 text-white px-3 py-1.5 rounded-lg disabled:opacity-50">Guardar</button>
            <button onClick={() => setAbierto(false)} className="text-xs text-slate-500 px-3 py-1.5">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}

function FormFacturaRecibida({
  subcontratoId, subcontratistaId, retencionDefecto, subiendo, setSubiendo, onError, onGuardada,
}: {
  subcontratoId: string
  subcontratistaId: string
  retencionDefecto: number
  subiendo: boolean
  setSubiendo: (v: boolean) => void
  onError: (m: string) => void
  onGuardada: () => void
}) {
  const [numero, setNumero] = useState("")
  const [fecha, setFecha] = useState(hoy())
  const [descripcion, setDescripcion] = useState("")
  const [monto, setMonto] = useState("")
  const [retPct, setRetPct] = useState(String(retencionDefecto))
  const [archivo, setArchivo] = useState<File | null>(null)

  const guardar = async () => {
    onError("")
    setSubiendo(true)
    try {
      let archivoPath: string | null = null
      let archivoNombre: string | null = null
      if (archivo) {
        const limpio = archivo.name.replace(/[^a-zA-Z0-9._-]/g, "_")
        archivoPath = `${subcontratistaId}/${Date.now()}_${limpio}`
        const supabase = createClient()
        const { error: upErr } = await supabase.storage.from("subcontratista-facturas").upload(archivoPath, archivo)
        if (upErr) throw new Error(`No se pudo subir el archivo: ${upErr.message}`)
        archivoNombre = archivo.name
      }
      const res = await crearFacturaRecibida({
        subcontratoId,
        numero,
        fecha,
        descripcion,
        monto: parseFloat(monto) || 0,
        retencionPct: parseFloat(retPct) || 0,
        archivoPath,
        archivoNombre,
      })
      if (res.error) throw new Error(res.error)
      onGuardada()
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <div className="border border-slate-200 bg-slate-50 rounded-xl p-4 mb-4 space-y-3">
      <p className="text-xs text-slate-500">
        Para facturas que te mandó por correo o WhatsApp. Se guarda ya aprobada, con la retención indicada, lista para registrar pagos.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="text-[11px] text-slate-500">Número *<input value={numero} onChange={(e) => setNumero(e.target.value)} className={inputCls} /></label>
        <label className="text-[11px] text-slate-500">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputCls} /></label>
        <label className="text-[11px] text-slate-500">Monto ($) *<input type="number" step="0.01" min="0" value={monto} onChange={(e) => setMonto(e.target.value)} className={inputCls} /></label>
        <label className="text-[11px] text-slate-500">Retención %<input type="number" step="0.01" min="0" max="99.99" value={retPct} onChange={(e) => setRetPct(e.target.value)} className={inputCls} /></label>
      </div>
      <label className="block text-[11px] text-slate-500">Concepto / descripción
        <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={inputCls} placeholder="Ej. Avance 1 — rough-in eléctrico" />
      </label>
      <label className="flex items-center gap-2 text-xs text-slate-600 border border-dashed border-slate-300 rounded-lg px-3 py-2.5 cursor-pointer hover:bg-white">
        <Paperclip className="h-4 w-4" />
        <span className="truncate">{archivo ? archivo.name : "Adjuntar la factura (PDF o foto)"}</span>
        <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
      </label>
      <button onClick={guardar} disabled={subiendo} className="inline-flex items-center gap-2 text-sm font-medium bg-slate-900 text-white px-4 py-2 rounded-lg hover:bg-slate-700 disabled:opacity-50">
        {subiendo && <Loader2 className="h-4 w-4 animate-spin" />} Guardar factura
      </button>
    </div>
  )
}
