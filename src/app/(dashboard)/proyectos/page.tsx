import { redirect } from "next/navigation"

// El listado de proyectos se integró en el Dashboard: se elige el proyecto
// con el selector de arriba a la derecha. Redirect para enlaces viejos.
export default function ProyectosPage() {
  redirect("/dashboard")
}
