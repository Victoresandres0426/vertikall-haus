import { redirect } from "next/navigation"
import { PortalHeader } from "../portal-header"
import { SinProyecto } from "../sin-proyecto"
import { cargarSesionCliente, obtenerProyectoCliente, t } from "../_shared"
import { FacturasSubcontratista, type ContratoSub, type FacturaSub } from "./facturas-subcontratista"

// Solo para el subcontratista: elabora y envía sus facturas al contratista
// principal y ve su estado (enviada / aprobada / rechazada / pagada).
export default async function MisFacturasPage() {
  const { supabase, perfil, esSubcontratista } = await cargarSesionCliente()
  if (!esSubcontratista) redirect("/portal-cliente")

  const proyecto = await obtenerProyectoCliente(supabase)
  const en = proyecto?.idioma_cliente === "en"
  const tf = t[en ? "en" : "es"]

  if (!proyecto) {
    return <SinProyecto mensaje={tf.cuentaSinProyecto} contacto={tf.contactaContacto} />
  }

  let subcontratistaId: string | null = null
  let contratos: ContratoSub[] = []
  let facturas: FacturaSub[] = []
  try {
    const { data } = await supabase.rpc("sub_mis_contratos")
    const d = data as { subcontratista_id: string | null; contratos: ContratoSub[] } | null
    subcontratistaId = d?.subcontratista_id ?? null
    contratos = (d?.contratos ?? []).map((c) => ({ ...c, monto_contrato: Number(c.monto_contrato), facturado: Number(c.facturado) }))
    const { data: fs } = await supabase.rpc("sub_mis_facturas")
    facturas = ((fs ?? []) as FacturaSub[]).map((f) => ({
      ...f,
      monto_bruto: Number(f.monto_bruto),
      retencion_monto: Number(f.retencion_monto),
      monto_neto: Number(f.monto_neto),
      pagado_total: Number(f.pagado_total),
      lineas: (f.lineas ?? []).map((l) => ({ concepto: l.concepto, monto: Number(l.monto) })),
    }))
  } catch (e) {
    console.error("sub_mis_contratos/sub_mis_facturas fallaron (¿falta la migración 168?):", e)
  }

  return (
    <div className="min-h-screen bg-[#F7F9FC]">
      <PortalHeader
        proyectoNombre={proyecto.nombre}
        idioma={en ? "en" : "es"}
        nombreCompleto={perfil.nombre_completo}
        seccion={en ? "My invoices" : "Mis facturas"}
        labelVolver={tf.volver}
      />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <FacturasSubcontratista subcontratistaId={subcontratistaId} contratos={contratos} facturas={facturas} en={en} />
      </main>
    </div>
  )
}
