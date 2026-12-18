"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

// Quién puede aprobar/pagar/subir facturas de subcontratistas
const ROLES_FINANZAS = ["administrador", "dueno", "superadmin"]

export type LineaFacturaSub = { concepto: string; monto: number }
export type PagoSub = {
  id: string
  factura_id: string | null
  tipo: "pago" | "liberacion_retencion"
  fecha: string
  monto: number
  metodo: string | null
  referencia: string | null
  notas: string | null
}
export type FacturaSubGestion = {
  id: string
  numero: string
  fecha: string
  descripcion: string | null
  monto_bruto: number
  retencion_pct: number
  retencion_monto: number
  monto_neto: number
  pagado_total: number
  estado: "borrador" | "enviada" | "aprobada" | "rechazada" | "pagada_parcial" | "pagada"
  motivo_rechazo: string | null
  archivo_path: string | null
  archivo_nombre: string | null
  origen: "portal" | "manual"
  lineas: LineaFacturaSub[]
}
export type ResumenContratoSub = {
  contratado: number
  facturado: number // bruto de facturas aprobadas o pagadas
  por_aprobar: number // bruto de facturas enviadas
  retenido: number
  retencion_liberada: number
  pagado: number
  por_pagar: number // neto aprobado - pagado
  sin_facturar: number // contratado - facturado
}
export type DatosFacturasContrato = {
  subcontratista_id: string
  alcance: string
  retencion_pct: number
  facturas: FacturaSubGestion[]
  pagos: PagoSub[]
  resumen: ResumenContratoSub
}

const r2 = (n: number) => Math.round(n * 100) / 100

async function acceso() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, error: "No autenticado" }
  const { data: perfil } = await supabase
    .from("perfiles_usuario")
    .select("rol, empresa_id")
    .eq("id", user.id)
    .single()
  if (!perfil || !ROLES_FINANZAS.includes(perfil.rol)) {
    return { ok: false as const, error: "No tienes permisos para gestionar facturas de subcontratistas" }
  }
  return { ok: true as const, supabase, userId: user.id, empresaId: perfil.empresa_id as string }
}

function revalidar() {
  revalidatePath("/subcontratistas")
}

function errTabla(e: { message?: string } | null | undefined, fallback: string) {
  return e?.message?.includes("subcontrato_") || e?.message?.includes("retencion_pct")
    ? "Falta correr la migración 168 en Supabase."
    : fallback
}

export async function cargarFacturasContrato(
  subcontratoId: string
): Promise<{ error?: string; datos?: DatosFacturasContrato }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "No autenticado" }

  const { data: c, error: errC } = await supabase
    .from("subcontratos")
    .select("id, subcontratista_id, alcance, monto_contrato, retencion_pct")
    .eq("id", subcontratoId)
    .single()
  if (errC || !c) return { error: errTabla(errC, "No se encontró el contrato.") }

  const [{ data: facts, error: errF }, { data: pagosRaw, error: errP }] = await Promise.all([
    supabase
      .from("subcontrato_facturas")
      .select("id, numero, fecha, descripcion, monto_bruto, retencion_pct, retencion_monto, monto_neto, pagado_total, estado, motivo_rechazo, archivo_path, archivo_nombre, origen, subcontrato_factura_lineas ( concepto, monto, orden )")
      .eq("subcontrato_id", subcontratoId)
      .order("created_at", { ascending: false }),
    supabase
      .from("subcontrato_pagos")
      .select("id, factura_id, tipo, fecha, monto, metodo, referencia, notas")
      .eq("subcontrato_id", subcontratoId)
      .order("fecha", { ascending: false }),
  ])
  if (errF || errP) return { error: errTabla(errF ?? errP, "No se pudieron cargar las facturas.") }

  const facturas: FacturaSubGestion[] = ((facts ?? []) as any[]).map((f) => ({
    id: f.id,
    numero: f.numero,
    fecha: f.fecha,
    descripcion: f.descripcion,
    monto_bruto: Number(f.monto_bruto),
    retencion_pct: Number(f.retencion_pct),
    retencion_monto: Number(f.retencion_monto),
    monto_neto: Number(f.monto_neto),
    pagado_total: Number(f.pagado_total),
    estado: f.estado,
    motivo_rechazo: f.motivo_rechazo,
    archivo_path: f.archivo_path,
    archivo_nombre: f.archivo_nombre,
    origen: f.origen,
    lineas: ((f.subcontrato_factura_lineas ?? []) as any[])
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
      .map((l) => ({ concepto: l.concepto, monto: Number(l.monto) })),
  }))
  const pagos: PagoSub[] = ((pagosRaw ?? []) as any[]).map((p) => ({ ...p, monto: Number(p.monto) }))

  const aprobadas = facturas.filter((f) => ["aprobada", "pagada_parcial", "pagada"].includes(f.estado))
  const facturado = aprobadas.reduce((s, f) => s + f.monto_bruto, 0)
  const retenido = aprobadas.reduce((s, f) => s + f.retencion_monto, 0)
  const pagado = pagos.filter((p) => p.tipo === "pago").reduce((s, p) => s + p.monto, 0)
  const liberada = pagos.filter((p) => p.tipo === "liberacion_retencion").reduce((s, p) => s + p.monto, 0)
  const netoAprobado = aprobadas.reduce((s, f) => s + f.monto_neto, 0)
  const contratado = Number(c.monto_contrato)

  return {
    datos: {
      subcontratista_id: c.subcontratista_id,
      alcance: c.alcance,
      retencion_pct: Number(c.retencion_pct ?? 0),
      facturas,
      pagos,
      resumen: {
        contratado,
        facturado: r2(facturado),
        por_aprobar: r2(facturas.filter((f) => f.estado === "enviada").reduce((s, f) => s + f.monto_bruto, 0)),
        retenido: r2(retenido),
        retencion_liberada: r2(liberada),
        pagado: r2(pagado),
        por_pagar: r2(Math.max(0, netoAprobado - pagado)),
        sin_facturar: r2(contratado - facturado),
      },
    },
  }
}

// Factura recibida por correo/WhatsApp: se sube al registro del subcontratista.
// Entra ya aprobada (la estás cargando tú) y con la retención del contrato.
export async function crearFacturaRecibida(input: {
  subcontratoId: string
  numero: string
  fecha: string
  descripcion: string
  monto: number
  retencionPct: number
  archivoPath: string | null
  archivoNombre: string | null
}): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  if (!input.numero?.trim()) return { error: "Escribe el número de factura" }
  if (!Number.isFinite(input.monto) || input.monto <= 0) return { error: "El monto debe ser mayor a cero" }
  if (!Number.isFinite(input.retencionPct) || input.retencionPct < 0 || input.retencionPct >= 100) {
    return { error: "La retención debe estar entre 0 y 99.99%" }
  }

  const { data: c } = await a.supabase
    .from("subcontratos")
    .select("id, subcontratista_id, proyecto_id")
    .eq("id", input.subcontratoId)
    .single()
  if (!c) return { error: "Contrato no encontrado" }

  const bruto = r2(input.monto)
  const ret = r2((bruto * input.retencionPct) / 100)
  const { data: f, error } = await a.supabase
    .from("subcontrato_facturas")
    .insert({
      empresa_id: a.empresaId,
      subcontrato_id: c.id,
      subcontratista_id: c.subcontratista_id,
      proyecto_id: c.proyecto_id,
      numero: input.numero.trim(),
      fecha: input.fecha || new Date().toISOString().slice(0, 10),
      descripcion: input.descripcion?.trim() || null,
      monto_bruto: bruto,
      retencion_pct: input.retencionPct,
      retencion_monto: ret,
      monto_neto: r2(bruto - ret),
      estado: "aprobada",
      archivo_path: input.archivoPath,
      archivo_nombre: input.archivoNombre,
      origen: "manual",
      creada_por: a.userId,
      aprobada_at: new Date().toISOString(),
      aprobada_por: a.userId,
    })
    .select("id")
    .single()
  if (error || !f) {
    console.error("crearFacturaRecibida:", error)
    return { error: errTabla(error, "No se pudo guardar la factura.") }
  }
  await a.supabase.from("subcontrato_factura_lineas").insert({
    factura_id: f.id,
    concepto: input.descripcion?.trim() || `Factura ${input.numero.trim()}`,
    monto: bruto,
    orden: 0,
  })
  revalidar()
  return {}
}

export async function aprobarFacturaSub(facturaId: string, retencionPct: number): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  if (!Number.isFinite(retencionPct) || retencionPct < 0 || retencionPct >= 100) {
    return { error: "La retención debe estar entre 0 y 99.99%" }
  }
  const { data: f } = await a.supabase
    .from("subcontrato_facturas")
    .select("id, estado, monto_bruto")
    .eq("id", facturaId)
    .single()
  if (!f) return { error: "Factura no encontrada" }
  if (f.estado !== "enviada") return { error: "Solo se pueden aprobar facturas enviadas" }

  const bruto = Number(f.monto_bruto)
  const ret = r2((bruto * retencionPct) / 100)
  const { error } = await a.supabase
    .from("subcontrato_facturas")
    .update({
      estado: "aprobada",
      retencion_pct: retencionPct,
      retencion_monto: ret,
      monto_neto: r2(bruto - ret),
      aprobada_at: new Date().toISOString(),
      aprobada_por: a.userId,
      motivo_rechazo: null,
    })
    .eq("id", facturaId)
  if (error) return { error: "No se pudo aprobar la factura." }
  revalidar()
  return {}
}

export async function rechazarFacturaSub(facturaId: string, motivo: string): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  if (!motivo?.trim()) return { error: "Indica el motivo del rechazo" }
  const { data, error } = await a.supabase
    .from("subcontrato_facturas")
    .update({ estado: "rechazada", motivo_rechazo: motivo.trim() })
    .eq("id", facturaId)
    .eq("estado", "enviada")
    .select("id")
  if (error) return { error: "No se pudo rechazar la factura." }
  if (!data || data.length === 0) return { error: "Solo se pueden rechazar facturas enviadas" }
  revalidar()
  return {}
}

export async function registrarPagoSub(input: {
  facturaId: string
  monto: number
  fecha: string
  metodo: string
  referencia: string
  notas: string
}): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  if (!Number.isFinite(input.monto) || input.monto <= 0) return { error: "El monto debe ser mayor a cero" }

  const { data: f } = await a.supabase
    .from("subcontrato_facturas")
    .select("id, subcontrato_id, estado, monto_neto, pagado_total")
    .eq("id", input.facturaId)
    .single()
  if (!f) return { error: "Factura no encontrada" }
  if (!["aprobada", "pagada_parcial"].includes(f.estado)) return { error: "Solo se paga una factura aprobada con saldo pendiente" }

  const saldo = r2(Number(f.monto_neto) - Number(f.pagado_total))
  if (input.monto > saldo + 0.005) return { error: `El pago excede el saldo pendiente (${saldo.toFixed(2)})` }

  const { error } = await a.supabase.from("subcontrato_pagos").insert({
    empresa_id: a.empresaId,
    subcontrato_id: f.subcontrato_id,
    factura_id: f.id,
    tipo: "pago",
    fecha: input.fecha || new Date().toISOString().slice(0, 10),
    monto: r2(input.monto),
    metodo: input.metodo?.trim() || null,
    referencia: input.referencia?.trim() || null,
    notas: input.notas?.trim() || null,
    creado_por: a.userId,
  })
  if (error) {
    console.error("registrarPagoSub:", error)
    return { error: "No se pudo registrar el pago." }
  }
  revalidar()
  return {}
}

export async function eliminarPagoSub(pagoId: string): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  const { error } = await a.supabase.from("subcontrato_pagos").delete().eq("id", pagoId)
  if (error) return { error: "No se pudo borrar el pago." }
  revalidar()
  return {}
}

export async function liberarRetencionSub(input: {
  subcontratoId: string
  monto: number
  fecha: string
  metodo: string
  referencia: string
}): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  if (!Number.isFinite(input.monto) || input.monto <= 0) return { error: "El monto debe ser mayor a cero" }

  const [{ data: facts }, { data: libs }] = await Promise.all([
    a.supabase
      .from("subcontrato_facturas")
      .select("retencion_monto")
      .eq("subcontrato_id", input.subcontratoId)
      .in("estado", ["aprobada", "pagada_parcial", "pagada"]),
    a.supabase
      .from("subcontrato_pagos")
      .select("monto")
      .eq("subcontrato_id", input.subcontratoId)
      .eq("tipo", "liberacion_retencion"),
  ])
  const retenido = ((facts ?? []) as any[]).reduce((s, f) => s + Number(f.retencion_monto), 0)
  const liberado = ((libs ?? []) as any[]).reduce((s, p) => s + Number(p.monto), 0)
  const pendiente = r2(retenido - liberado)
  if (input.monto > pendiente + 0.005) return { error: `Solo hay ${pendiente.toFixed(2)} de retención pendiente` }

  const { error } = await a.supabase.from("subcontrato_pagos").insert({
    empresa_id: a.empresaId,
    subcontrato_id: input.subcontratoId,
    factura_id: null,
    tipo: "liberacion_retencion",
    fecha: input.fecha || new Date().toISOString().slice(0, 10),
    monto: r2(input.monto),
    metodo: input.metodo?.trim() || null,
    referencia: input.referencia?.trim() || null,
    creado_por: a.userId,
  })
  if (error) return { error: "No se pudo registrar la liberación." }
  revalidar()
  return {}
}

export async function eliminarFacturaSubGestion(facturaId: string): Promise<{ error?: string }> {
  const a = await acceso()
  if (!a.ok) return { error: a.error }
  const { data: f } = await a.supabase
    .from("subcontrato_facturas")
    .select("id, estado, pagado_total, archivo_path")
    .eq("id", facturaId)
    .single()
  if (!f) return { error: "Factura no encontrada" }
  if (Number(f.pagado_total) > 0) return { error: "Esta factura tiene pagos registrados. Borra primero los pagos." }

  const { error } = await a.supabase.from("subcontrato_facturas").delete().eq("id", facturaId)
  if (error) return { error: "No se pudo borrar la factura." }
  if (f.archivo_path) {
    await a.supabase.storage.from("subcontratista-facturas").remove([f.archivo_path]).catch(() => undefined)
  }
  revalidar()
  return {}
}
