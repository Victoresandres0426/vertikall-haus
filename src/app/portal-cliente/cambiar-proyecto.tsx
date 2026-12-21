"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { cambiarProyectoPortal } from "./cambiar-proyecto-action"

export type ProyectoPortal = { id: string; nombre: string; actual: boolean }

// Barra fina arriba del portal: solo aparece cuando la cuenta tiene acceso
// a más de un proyecto.
export function CambiarProyecto({ proyectos }: { proyectos: ProyectoPortal[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const actual = proyectos.find((p) => p.actual)?.id ?? proyectos[0]?.id

  return (
    <div className="bg-slate-900 text-white">
      <div className="max-w-4xl mx-auto px-6 py-1.5 flex items-center gap-2 text-xs">
        <span className="text-slate-300">Proyecto / Project:</span>
        <select
          value={actual}
          disabled={pending}
          onChange={(e) =>
            start(async () => {
              const r = await cambiarProyectoPortal(e.target.value)
              if (!r.error) router.refresh()
            })
          }
          className="bg-slate-800 border border-slate-600 rounded px-2 py-1 text-xs text-white"
        >
          {proyectos.map((p) => (
            <option key={p.id} value={p.id}>{p.nombre}</option>
          ))}
        </select>
        {pending && <span className="text-slate-400">…</span>}
      </div>
    </div>
  )
}
