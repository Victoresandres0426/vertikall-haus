"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { usePathname } from "next/navigation"
import { HelpCircle, X, Send, Loader2 } from "lucide-react"
import { preguntarAyuda, type MensajeAyuda } from "@/app/ayuda-actions"

const SUGERENCIAS = [
  "¿Cómo registro un change order?",
  "¿Cómo subo fotos a una carpeta?",
  "¿Cómo cobro un anticipo?",
]

// Botón flotante de ayuda con chat. Va en los layouts del panel y del portal.
export function AyudaFlotante() {
  const pathname = usePathname()
  const [abierto, setAbierto] = useState(false)
  const [mensajes, setMensajes] = useState<MensajeAyuda[]>([])
  const [texto, setTexto] = useState("")
  const [error, setError] = useState("")
  const [restantes, setRestantes] = useState<number | null>(null)
  const [isPending, startTransition] = useTransition()
  const finRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [mensajes, isPending, abierto])

  const enviar = (pregunta: string) => {
    const q = pregunta.trim()
    if (!q || isPending) return
    setError("")
    const nuevo: MensajeAyuda[] = [...mensajes, { role: "user", content: q }]
    setMensajes(nuevo)
    setTexto("")
    startTransition(async () => {
      const res = await preguntarAyuda(nuevo, pathname ?? "")
      if (res.restantes !== undefined) setRestantes(res.restantes)
      if (res.error) setError(res.error)
      else if (res.respuesta) setMensajes((prev) => [...prev, { role: "assistant", content: res.respuesta! }])
    })
  }

  return (
    <>
      {!abierto && (
        <button
          onClick={() => setAbierto(true)}
          className="fixed bottom-4 right-4 z-[60] h-12 w-12 rounded-full bg-slate-900 text-white shadow-lg flex items-center justify-center hover:bg-slate-700"
          title="Ayuda"
          aria-label="Abrir ayuda"
        >
          <HelpCircle className="h-6 w-6" />
        </button>
      )}

      {abierto && (
        <div className="fixed z-[60] bottom-0 right-0 sm:bottom-4 sm:right-4 w-full sm:w-[380px] h-[85vh] sm:h-[560px] max-h-[100vh] bg-white sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <div>
              <p className="text-sm font-semibold text-slate-900">Ayuda</p>
              <p className="text-[11px] text-slate-400">
                {restantes === null
                  ? "Hasta 3 preguntas por día"
                  : restantes > 0
                    ? `Te quedan ${restantes} pregunta${restantes === 1 ? "" : "s"} hoy`
                    : "Sin preguntas por hoy"}
              </p>
            </div>
            <button onClick={() => setAbierto(false)} className="text-slate-400 hover:text-slate-700" aria-label="Cerrar ayuda">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm">
            {mensajes.length === 0 && (
              <div className="space-y-2">
                <p className="text-slate-500">Hola, ¿en qué te ayudo?</p>
                {SUGERENCIAS.map((s) => (
                  <button
                    key={s}
                    onClick={() => enviar(s)}
                    className="block w-full text-left text-xs border border-slate-200 rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {mensajes.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[85%] bg-slate-900 text-white rounded-2xl rounded-br-sm px-3 py-2 whitespace-pre-wrap"
                      : "max-w-[90%] bg-slate-100 text-slate-800 rounded-2xl rounded-bl-sm px-3 py-2 whitespace-pre-wrap"
                  }
                >
                  {m.content}
                </div>
              </div>
            ))}
            {isPending && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Escribiendo…
              </div>
            )}
            {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">{error}</p>}
            <div ref={finRef} />
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); enviar(texto) }}
            className="flex items-center gap-2 border-t border-slate-100 p-3"
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escribe tu pregunta…"
              maxLength={1000}
              className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              type="submit"
              disabled={isPending || !texto.trim() || restantes === 0}
              className="h-9 w-9 rounded-lg bg-slate-900 text-white flex items-center justify-center disabled:opacity-40"
              aria-label="Enviar"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  )
}
