import { FichaProyecto } from "./ficha-proyecto"

export default async function ProyectoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <FichaProyecto id={id} />
}
