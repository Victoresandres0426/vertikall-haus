import { redirect } from "next/navigation"

// La pantalla Recursos se eliminó: sus datos viven en Presupuesto,
// Materiales y la ficha de cada proyecto. Se deja el redirect para que
// los enlaces o marcadores viejos no den 404.
export default function RecursosPage() {
  redirect("/presupuesto")
}
