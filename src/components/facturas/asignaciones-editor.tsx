"use client"

import { useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"

export type LineaEditor = { clave: string; valor: string }

type Opciones = {
  actividades: { id: string; codigo: string | null; nombre: string }[]
  cos: { id: string; numero: string | null; titulo: string }[]
}

// Convierte la clave elegida en el selector ("act:<id>", "co:<id>", "ind", "util", "otro")
// al formato que guarda la base.
export function lineasParaGuardar(lineas: LineaEditor[]) {
  return lineas
    .map((l) => {
      const valor = parseFloat(l.valor)
      if (!l.clave || !(valor > 0)) return null
      if (l.clave.startsWith("act:")) return { tipo: "actividad" as const, actividad_id: l.clave.slice(4), valor_trabajo: valor }
      if (l.clave.startsWith("co:")) return { tipo: "change_order" as const, change_order_id: l.clave.slice(3), valor_trabajo: valor }
      if (l.clave === "ind") return { tipo: "indirectos" as const, valor_trabajo: valor }
      if (l.clave === "util") return { tipo: "utilidad" as const, valor_trabajo: valor }
      return { tipo: "otro" as const, concepto: "Otro", valor_trabajo: valor }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
}

export function AsignacionesEditor({
  proyectoId,
  lineas,
  onChange,
  montoFactura,
}: {
  proyectoId: string
  lineas: LineaEditor[]
  onChange: (l: LineaEditor[]) => void
  montoFactura?: number
}) {
  const [op, setOp] = useState<Opciones>({ actividades: [], cos: [] })

  useEffect(() => {
    if (!proyectoId) return
    let cancelado = false
    ;(async () => {
      const supabase = createClient()
      const [{ data: acts }, { data: cos }] = await Promise.all([
        supabase.from("actividades").select("id, codigo, nombre").eq("proyecto_id", proyectoId).eq("activa", true).order("codigo"),
        supabase.from("change_orders").select("id, numero, titulo").eq("proyecto_id", proyectoId).in("estado", ["aprobado", "facturado", "cobrado"]).order("numero"),
      ])
      if (!cancelado) setOp({ actividades: acts ?? [], cos: cos ?? [] })
    })()
    return () => { cancelado = true }
  }, [proyectoId])

  const total = lineas.reduce((s, l) => s + (parseFloat(l.valor) || 0), 0)
  const set = (i: number, patch: Partial<LineaEditor>) =>
    onChange(lineas.map((l, k) => (k === i ? { ...l, ...patch } : l)))

  return (
    <div className="space-y-2">
      {lineas.map((l, i) => (
        <div key={i} className="flex gap-2 items-center">
          <select
            value={l.clave}
            onChange={(e) => set(i, { clave: e.target.value })}
            className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white"
          >
            <option value="">Elige qué cubre…</option>
            <option value="ind">Costos indirectos</option>
            <option value="util">Utilidad del contratista</option>
            {op.actividades.length > 0 && (
              <optgroup label="Actividades">
                {op.actividades.map((a) => (
                  <option key={a.id} value={`act:${a.id}`}>{(a.codigo ? a.codigo + " — " : "") + a.nombre}</option>
                ))}
              </optgroup>
            )}
            {op.cos.length > 0 && (
              <optgroup label="Change Orders">
                {op.cos.map((c) => (
                  <option key={c.id} value={`co:${c.id}`}>{(c.numero ?? "CO") + " — " + c.titulo}</option>
                ))}
              </optgroup>
            )}
            <option value="otro">Otro (fuera del contrato)</option>
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            value={l.valor}
            onChange={(e) => set(i, { valor: e.target.value })}
            placeholder="Valor $"
            className="w-28 border border-slate-200 rounded-lg px-2 py-1.5 text-xs"
          />
          <button type="button" onClick={() => onChange(lineas.filter((_, k) => k !== i))} className="text-slate-400 hover:text-red-500">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...lineas, { clave: "", valor: "" }])}
        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
      >
        <Plus className="h-3.5 w-3.5" /> Agregar renglón
      </button>
      <p className="text-[11px] text-slate-500">
        Escribe el <strong>valor completo del trabajo</strong> que cubre cada renglón. Si la factura es un saldo
        después de un anticipo (ej. el 70%), el valor es mayor que lo cobrado: cobrado ÷ 0.70.
        {montoFactura != null && montoFactura > 0 && (
          <> Asignado: <strong>${total.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong> · cobrado en la factura: ${montoFactura.toLocaleString("en-US", { maximumFractionDigits: 2 })}.</>
        )}
      </p>
    </div>
  )
}
