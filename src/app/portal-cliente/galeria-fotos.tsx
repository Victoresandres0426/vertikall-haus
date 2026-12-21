"use client"

import { useState } from "react"
import { ArrowLeft, X, Play } from "lucide-react"

// Antes las fotos abrían en una pestaña nueva del navegador (target
//="_blank") -- en la tablet del cliente eso se sentía como un
// callejón sin salida, sin manera clara de volver al portal. Este
// visor las abre DENTRO de la misma página, con un botón explícito de
// "Volver" arriba.
const esVideo = (nombre: string) => /\.(mp4|mov|m4v|webm|3gp)$/i.test(nombre)

export function GaleriaFotos({
  fotos,
  columnas = "grid-cols-2 sm:grid-cols-4",
  labelVolver = "Volver",
}: {
  fotos: { url: string; alt: string; thumb?: string; detalle?: string }[]
  columnas?: string
  labelVolver?: string
}) {
  const [abierta, setAbierta] = useState<number | null>(null)

  if (fotos.length === 0) return null

  return (
    <>
      <div className={`grid ${columnas} gap-2`}>
        {fotos.map((f, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setAbierta(i)}
            className="block rounded-lg overflow-hidden border border-slate-100"
          >
            {esVideo(f.alt) ? (
              <div className="relative w-full h-28 bg-slate-900">
                <video src={f.url} preload="metadata" muted playsInline className="w-full h-28 object-cover" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                  <Play className="h-8 w-8" />
                </span>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={f.thumb ?? f.url}
                alt={f.alt}
                loading="lazy"
                decoding="async"
                className="w-full h-28 object-cover"
                onError={(e) => { if (f.thumb && e.currentTarget.src !== f.url) e.currentTarget.src = f.url }}
              />
            )}
          </button>
        ))}
      </div>

      {abierta !== null && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 shrink-0">
            <button
              type="button"
              onClick={() => setAbierta(null)}
              className="flex items-center gap-1.5 text-white text-sm font-medium"
            >
              <ArrowLeft className="h-5 w-5" /> {labelVolver}
            </button>
            {fotos[abierta].detalle && (
              <p className="text-white/80 text-xs text-center px-2 truncate">{fotos[abierta].detalle}</p>
            )}
            <button type="button" onClick={() => setAbierta(null)} className="text-white p-1">
              <X className="h-6 w-6" />
            </button>
          </div>
          <div
            className="flex-1 flex items-center justify-center p-4 overflow-auto"
            onClick={() => setAbierta(null)}
          >
            {esVideo(fotos[abierta].alt) ? (
              <video
                src={fotos[abierta].url}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-full"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={fotos[abierta].url}
                alt={fotos[abierta].alt}
                className="max-w-full max-h-full object-contain"
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        </div>
      )}
    </>
  )
}
