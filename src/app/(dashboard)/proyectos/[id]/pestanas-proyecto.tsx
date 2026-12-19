"use client"

import { useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export type PestanaProyecto = {
  id: string
  label: string
  badge?: number | string
  content: ReactNode
}

// Divide la ficha del proyecto en pestañas. El contenido de cada pestaña se
// renderiza en el servidor y llega ya armado; aquí solo se decide cuál se ve.
// Las pestañas inactivas se ocultan con CSS (no se desmontan) para que un
// formulario a medias no se pierda al cambiar de pestaña.
export function PestanasProyecto({ pestanas, inicial }: { pestanas: PestanaProyecto[]; inicial?: string }) {
  const [activa, setActiva] = useState(inicial && pestanas.some((p) => p.id === inicial) ? inicial : pestanas[0]?.id)

  return (
    <div className="space-y-6">
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 -mx-1 px-1">
        {pestanas.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setActiva(p.id)}
            className={cn(
              "shrink-0 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-1.5",
              activa === p.id
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            {p.label}
            {p.badge !== undefined && p.badge !== 0 && p.badge !== "" && (
              <span className="text-[10px] font-semibold bg-red-100 text-red-700 rounded-full px-1.5 py-0.5">{p.badge}</span>
            )}
          </button>
        ))}
      </div>

      {pestanas.map((p) => (
        <div key={p.id} className={cn("space-y-6", activa === p.id ? "" : "hidden")}>
          {p.content}
        </div>
      ))}
    </div>
  )
}
