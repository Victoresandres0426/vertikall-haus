"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { FacturasContratoModal } from "../../subcontratistas/facturas-contrato-modal"

export type SubcontratoFila = {
  id: string; alcance: string; monto_contrato: number
  fecha_inicio: string | null; fecha_fin: string | null; estado: string
  compania: string; especialidad: string | null; contacto: string | null; telefono: string | null
  facturado: number; pagado: number; retenido: number; porAprobar: number; porPagar: number
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

export function SubcontratistasProyecto({ subcontratos }: { subcontratos: SubcontratoFila[] }) {
  const router = useRouter()
  const [abierto, setAbierto] = useState<SubcontratoFila | null>(null)

  return (
    <>
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {subcontratos.map((s) => {
          const porPagar = s.porPagar
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setAbierto(s)}
              className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800">
                    {s.compania}
                    {s.especialidad && <span className="ml-2 text-xs font-normal text-slate-400">{s.especialidad}</span>}
                    {s.porAprobar > 0 && (
                      <span className="ml-2 text-[10px] font-semibold bg-blue-100 text-blue-700 rounded-full px-2 py-0.5">
                        {s.porAprobar} por aprobar
                      </span>
                    )}
                  </p>
                  {s.alcance && <p className="text-xs text-slate-500 truncate">{s.alcance}</p>}
                  <p className="text-xs text-slate-400">{[s.contacto, s.telefono].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-slate-800">{money(s.monto_contrato)}</p>
                  <p className="text-[11px] text-slate-400 capitalize">{s.estado}</p>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                <Dato label="Facturado" valor={money(s.facturado)} />
                <Dato label="Pagado" valor={money(s.pagado)} cls="text-emerald-600" />
                <Dato label="Por pagar" valor={money(porPagar)} cls={porPagar > 0 ? "text-amber-600" : undefined} />
                <Dato label="Retenido" valor={money(s.retenido)} />
              </div>
              <p className="mt-1 text-[11px] text-blue-600">Ver facturas y pagos →</p>
            </button>
          )
        })}
      </div>

      {abierto && (
        <FacturasContratoModal
          subcontratoId={abierto.id}
          titulo={`${abierto.compania}${abierto.alcance ? " · " + abierto.alcance : ""}`}
          onClose={() => setAbierto(null)}
          onCambio={() => router.refresh()}
        />
      )}
    </>
  )
}

function Dato({ label, valor, cls }: { label: string; valor: string; cls?: string }) {
  return (
    <div className="bg-slate-50 rounded-lg py-1.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`text-xs font-semibold ${cls ?? "text-slate-700"}`}>{valor}</p>
    </div>
  )
}
