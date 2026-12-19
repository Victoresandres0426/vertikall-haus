import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

// Barras de pestañas compartidas. En el menú lateral cada grupo es una sola
// entrada y aquí se navega entre sus pantallas (cada una sigue siendo su
// propia ruta). Cada pestaña solo se muestra a los roles que pueden verla;
// si queda una sola, la barra no se dibuja.
type Tab = { id: string; href: string; label: string; roles?: string[] }

async function rolActual(): Promise<string | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from("perfiles_usuario").select("rol").eq("id", user.id).single()
  return data?.rol ?? null
}

async function BarraTabs({ tabs, actual }: { tabs: Tab[]; actual: string }) {
  const rol = await rolActual()
  const visibles = tabs.filter((t) => !t.roles || (rol && t.roles.includes(rol)))
  if (visibles.length < 2) return null

  return (
    <div className="flex gap-1 border-b border-slate-200 bg-white px-6 overflow-x-auto">
      {visibles.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          className={cn(
            "shrink-0 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors",
            actual === t.id
              ? "border-slate-900 text-slate-900"
              : "border-transparent text-slate-500 hover:text-slate-700"
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  )
}

const GESTION = ["administrador", "dueno", "superadmin"]

export function FinanzasTabs({ actual }: { actual: "facturas" | "flujo-caja" | "auditoria" }) {
  return (
    <BarraTabs
      actual={actual}
      tabs={[
        { id: "facturas", href: "/facturas", label: "Facturas" },
        { id: "flujo-caja", href: "/flujo-caja", label: "Flujo de caja" },
        { id: "auditoria", href: "/auditoria", label: "Auditoría", roles: GESTION },
      ]}
    />
  )
}

export function PersonalTabs({ actual }: { actual: "personal" | "nomina" }) {
  return (
    <BarraTabs
      actual={actual}
      tabs={[
        { id: "personal", href: "/personal", label: "Personal", roles: GESTION },
        { id: "nomina", href: "/nomina", label: "Nómina", roles: [...GESTION, "project_manager"] },
      ]}
    />
  )
}

export function AnalisisTabs({ actual }: { actual: "desempeno" | "riesgos" }) {
  return (
    <BarraTabs
      actual={actual}
      tabs={[
        { id: "desempeno", href: "/desempeno", label: "Desempeño (IIDP)" },
        { id: "riesgos", href: "/riesgos", label: "Riesgos", roles: [...GESTION, "project_manager"] },
      ]}
    />
  )
}
