import { createClient } from "@/lib/supabase/server"
import { AyudaFlotante } from "@/components/ayuda/ayuda-flotante"
import { VistaPreviaBanner } from "@/components/layout/vista-previa-banner"
import { CambiarProyecto, type ProyectoPortal } from "./cambiar-proyecto"

// Solo agrega el banner "Vista previa como ..." cuando el dueño está usando
// "Ver como" -- para clientes/colaboradores reales no cambia nada.
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  let rolPreview: string | null = null
  try {
    const supabase = await createClient()
    const { data } = await supabase.rpc("vista_previa_actual")
    rolPreview = (data as { rol?: string } | null)?.rol ?? null
  } catch {
    rolPreview = null
  }

  // Cuentas con acceso a varios proyectos (migración 173): selector arriba.
  let proyectos: ProyectoPortal[] = []
  if (!rolPreview) {
    try {
      const supabase = await createClient()
      const { data } = await supabase.rpc("portal_mis_proyectos")
      if (Array.isArray(data)) proyectos = data as ProyectoPortal[]
    } catch {
      proyectos = []
    }
  }

  return (
    <>
      {rolPreview && <VistaPreviaBanner rol={rolPreview} />}
      {proyectos.length > 1 && <CambiarProyecto proyectos={proyectos} />}
      {children}
      <AyudaFlotante />
    </>
  )
}
