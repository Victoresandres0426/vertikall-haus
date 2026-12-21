import { FichaProyecto } from "./ficha-proyecto"

// La lectura del permiso con IA (acción del servidor) puede tardar ~30 s.
export const maxDuration = 60

export default async function ProyectoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <FichaProyecto id={id} />
}
