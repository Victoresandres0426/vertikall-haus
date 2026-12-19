import { redirect } from "next/navigation"

// Las alertas ahora viven dentro de cada proyecto (pestaña Alertas del
// Proyecto). Redirect para enlaces viejos.
export default function AlertasPage() {
  redirect("/dashboard")
}
