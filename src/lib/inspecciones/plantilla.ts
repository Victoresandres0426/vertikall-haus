// ============================================================
// Plantilla de inspecciones — Miami-Dade County (vivienda nueva)
// ============================================================
// Sale de la "Building Permit and Inspection Record" (tarjeta del permiso).
// Cada permiso trae su propia lista; esta plantilla es el punto de partida
// para una casa unifamiliar nueva con garage, ventanas, techo, A/C, plomería
// y electricidad, y se puede editar después (borrar/agregar inspecciones).
//
// `etapa` ordena las inspecciones en el MOMENTO de la obra en que se piden.
// `palabras` sirve para sugerir automáticamente las actividades del proyecto
// que debe cubrir cada inspección (por nombre); el usuario puede cambiarlas.
// `depende` = claves de otras inspecciones que deben estar aprobadas antes
// (la tarjeta indica que rough eléctrico, plomería y mecánico se aprueban
// antes de pedir framing).
// ============================================================

export type Disciplina = "building" | "mechanical" | "plumbing" | "electrical" | "fire" | "otros"

export type PlantillaInspeccion = {
  clave: string
  etapa: string
  etapaOrden: number
  area: string
  disciplina: Disciplina
  codigo: string
  nombre: string
  palabras: string[]
  depende?: string[]
}

const E1 = { etapa: "1. Inicio de obra", etapaOrden: 1 }
const E2 = { etapa: "2. Cimentación y bajo losa", etapaOrden: 2 }
const E3 = { etapa: "3. Instalaciones rough-in", etapaOrden: 3 }
const E4 = { etapa: "4. Estructura y techo", etapaOrden: 4 }
const E5 = { etapa: "5. Cierre de paredes", etapaOrden: 5 }
const E6 = { etapa: "6. Finales", etapaOrden: 6 }

export const PLANTILLA_MIAMI_DADE: PlantillaInspeccion[] = [
  // 1. Inicio
  { clave: "plumb-012", ...E1, area: "Plumbing · Baño portátil", disciplina: "plumbing", codigo: "012", nombre: "Temporary for construction (baño portátil)", palabras: ["movilizaci", "instalaciones temporales", "baño port", "letrina"] },

  // 2. Cimentación / bajo losa
  { clave: "mech-ac-023", ...E2, area: "Mechanical · A/C", disciplina: "mechanical", codigo: "023", nombre: "Underground (A/C)", palabras: ["bajo losa", "ducto subterr", "a/c bajo", "aire acondicionado bajo"] },
  { clave: "mech-vent-023", ...E2, area: "Mechanical · Ventilación", disciplina: "mechanical", codigo: "023", nombre: "Underground (ventilación mecánica)", palabras: ["bajo losa", "ventilaci"] },
  { clave: "plumb-015", ...E2, area: "Plumbing", disciplina: "plumbing", codigo: "015", nombre: "Ground rough (tubería bajo losa)", palabras: ["plomer", "hidrosanit", "sanitari", "drenaje", "tuber"] },
  { clave: "plumb-018", ...E2, area: "Plumbing", disciplina: "plumbing", codigo: "018", nombre: "Sewer and relay / water service (acometidas)", palabras: ["acometida", "alcantarill", "sewer", "agua potable", "servicio de agua"] },
  { clave: "elec-074", ...E2, area: "Electrical", disciplina: "electrical", codigo: "074", nombre: "Foundation grounding (tierra en cimentación)", palabras: ["tierra", "grounding", "puesta a tierra", "cimentaci"] },
  { clave: "bld-004", ...E2, area: "Building", disciplina: "building", codigo: "004", nombre: "Foundation / monolithic slab", palabras: ["cimentaci", "zapata", "footing", "foundation", "excavaci", "fundaci"] },
  { clave: "bld-006", ...E2, area: "Building", disciplina: "building", codigo: "006", nombre: "Slab (losa)", palabras: ["losa", "slab", "contrapiso", "piso de concreto"] },
  { clave: "elec-006", ...E2, area: "Electrical", disciplina: "electrical", codigo: "006", nombre: "Slab (eléctrico en losa)", palabras: ["losa", "slab", "conduit", "canaliza"] },

  // 4. Estructura y techo (se pide después de rough? la tarjeta pide rough antes de framing)
  { clave: "bld-005", ...E4, area: "Building", disciplina: "building", codigo: "005", nombre: "Tie beam / reinforcing (vigas de amarre y refuerzo)", palabras: ["viga", "tie beam", "columna", "castillo", "refuerzo", "acero", "cmu", "block", "bloque", "muro estructural"] },
  { clave: "bld-072", ...E4, area: "Building", disciplina: "building", codigo: "072", nombre: "Roof truss / perm bracing / sheathing", palabras: ["cercha", "truss", "techo", "cubierta", "estructura de techo", "roof"] },
  { clave: "roof-059", ...E4, area: "Building · Techo (gravel/SBS)", disciplina: "building", codigo: "059", nombre: "Before anchor sheet is covered (antes de cubrir la lámina base)", palabras: ["impermeabiliz", "membrana", "techo", "cubierta", "roof"] },

  // 3. Rough-in
  { clave: "mech-ac-002", ...E3, area: "Mechanical · A/C", disciplina: "mechanical", codigo: "002", nombre: "Rough (A/C)", palabras: ["aire acondicionado", "a/c", "hvac", "ducto", "clima"] },
  { clave: "mech-heat-002", ...E3, area: "Mechanical · Calefacción", disciplina: "mechanical", codigo: "002", nombre: "Rough (calefacción)", palabras: ["calefacci", "heating"] },
  { clave: "mech-vent-002", ...E3, area: "Mechanical · Ventilación", disciplina: "mechanical", codigo: "002", nombre: "Rough (ventilación mecánica)", palabras: ["ventilaci", "extractor"] },
  { clave: "mech-ac-029", ...E3, area: "Mechanical · A/C", disciplina: "mechanical", codigo: "029", nombre: "Pressure test (prueba de presión A/C)", palabras: ["aire acondicionado", "a/c", "hvac", "refrigerante", "presi"] },
  { clave: "plumb-002", ...E3, area: "Plumbing", disciplina: "plumbing", codigo: "002", nombre: "Rough (plomería)", palabras: ["plomer", "hidrosanit", "sanitari", "tuber", "agua"] },
  { clave: "elec-002", ...E3, area: "Electrical", disciplina: "electrical", codigo: "002", nombre: "Rough (eléctrico)", palabras: ["el\u00e9ctric", "electric", "cableado", "canaliza", "tablero"] },
  { clave: "bld-007", ...E4, area: "Building", disciplina: "building", codigo: "007", nombre: "Framing / fire stopping (+ ventanas)", palabras: ["framing", "estructura", "muros", "tabique", "ventana"], depende: ["mech-ac-002", "mech-heat-002", "mech-vent-002", "plumb-002", "elec-002"] },
  { clave: "win-007", ...E4, area: "Building · Ventanas", disciplina: "building", codigo: "007", nombre: "Framing / fire stopping windows (ventanas)", palabras: ["ventana", "window", "carpinter\u00eda de aluminio", "vidrio"] },

  // 5. Cierre de paredes
  { clave: "bld-071", ...E5, area: "Building", disciplina: "building", codigo: "071", nombre: "Insulation (aislamiento)", palabras: ["aislamiento", "insulation", "aislante"] },
  { clave: "bld-073", ...E5, area: "Building", disciplina: "building", codigo: "073", nombre: "Lathing / firewall / drywall", palabras: ["drywall", "yeso", "cart\u00f3n yeso", "estuco", "lath", "firewall", "gypsum"] },

  // 6. Finales
  { clave: "win-001", ...E6, area: "Building · Ventanas", disciplina: "building", codigo: "001", nombre: "Final (ventanas)", palabras: ["ventana", "window", "vidrio"] },
  { clave: "roof-001", ...E6, area: "Building · Techo (gravel/SBS)", disciplina: "building", codigo: "001", nombre: "Final (techo)", palabras: ["impermeabiliz", "membrana", "techo", "cubierta", "roof"] },
  { clave: "gar-001", ...E6, area: "Building · Garage y puerta", disciplina: "building", codigo: "001", nombre: "Final (garage y puerta industrial)", palabras: ["garage", "garaje", "portón", "puerta de garage"] },
  { clave: "mech-ac-001", ...E6, area: "Mechanical · A/C", disciplina: "mechanical", codigo: "001", nombre: "Final (A/C)", palabras: ["aire acondicionado", "a/c", "hvac", "equipos mec"] },
  { clave: "mech-heat-001", ...E6, area: "Mechanical · Calefacción", disciplina: "mechanical", codigo: "001", nombre: "Final (calefacción)", palabras: ["calefacci", "heating"] },
  { clave: "mech-vent-001", ...E6, area: "Mechanical · Ventilación", disciplina: "mechanical", codigo: "001", nombre: "Final (ventilación mecánica)", palabras: ["ventilaci", "extractor"] },
  { clave: "plumb-001", ...E6, area: "Plumbing", disciplina: "plumbing", codigo: "001", nombre: "Final (plomería)", palabras: ["plomer", "sanitari", "grifer", "aparatos sanitarios", "accesorios de ba\u00f1o"] },
  { clave: "elec-001", ...E6, area: "Electrical", disciplina: "electrical", codigo: "001", nombre: "Final (eléctrico)", palabras: ["luminaria", "el\u00e9ctric", "electric", "apagador", "tomacorriente", "iluminaci"] },
  { clave: "bld-108", ...E6, area: "Building", disciplina: "building", codigo: "108", nombre: "Final zoning and landscape (zonificación y paisajismo)", palabras: ["paisaj", "landscape", "jard\u00edn", "jardin", "exterior", "riego"] },
  { clave: "bld-001", ...E6, area: "Building", disciplina: "building", codigo: "001", nombre: "FINAL (edificación) — última inspección", palabras: ["limpieza final", "entrega", "pintura", "acabados"], depende: ["win-001", "roof-001", "gar-001", "mech-ac-001", "mech-heat-001", "mech-vent-001", "plumb-001", "elec-001", "bld-108"] },
]

export type Retencion = { codigo: string; descripcion: string; cumplida: boolean }

// "Completion holds": requisitos que deben cumplirse antes del final.
export const RETENCIONES_MIAMI_DADE: Retencion[] = [
  { codigo: "451", descripcion: "Door blower test requerido en el final", cumplida: false },
  { codigo: "159", descripcion: "Special inspector aprobado para esta obra", cumplida: false },
  { codigo: "024", descripcion: "Shop drawings requeridos para barandas", cumplida: false },
  { codigo: "023", descripcion: "Shop drawings requeridos para skylight", cumplida: false },
  { codigo: "425", descripcion: "Shop drawings requeridos para escaleras de acero", cumplida: false },
  { codigo: "446", descripcion: "Inspección PWD P&D (Public Works)", cumplida: false },
  { codigo: "435", descripcion: "Public Works: retención por árboles de calle", cumplida: false },
  { codigo: "196", descripcion: "Certificado final de paisajismo por arquitecto paisajista", cumplida: false },
  { codigo: "214", descripcion: "Inspección de zonificación requerida", cumplida: false },
  { codigo: "119", descripcion: "Final: ver hoja de datos de zonificación (ZNG)", cumplida: false },
]

// Página donde se programa/cancela la inspección (necesita # de permiso y el
// código de 3 dígitos de la inspección). Seguimiento: ruta del día del inspector.
export const URL_SOLICITUD_MIAMI_DADE = "https://www.miamidade.gov/Apps/RER/ePermittingMenu/Home/Permits"
export const URL_SEGUIMIENTO_MIAMI_DADE = "https://www.miamidade.gov/Apps/RER/Mobile3/Home/PermitRoutes"
export const REGLA_SOLICITUD_MIAMI_DADE =
  "Se solicita de lunes a viernes, un día hábil antes de la fecha deseada y antes de las 4 PM. Inspecciones de 8 AM a 3:30 PM. Llevar en obra los planos sellados y la tarjeta del permiso, con la dirección visible desde la calle."

// Jurisdicciones con datos verificados. Para cualquier otra ciudad se elige
// "Otra" y se escribe el enlace y teléfonos a mano en la pestaña Inspecciones.
export const JURISDICCIONES: { nombre: string; url: string; telInspecciones: string; telBomberos: string }[] = [
  { nombre: "Miami-Dade County", url: URL_SOLICITUD_MIAMI_DADE, telInspecciones: "(786) 315-2100", telBomberos: "(786) 315-2770" },
]
export const TEL_INSPECCIONES_MIAMI_DADE = "(786) 315-2100"
export const TEL_BOMBEROS_MIAMI_DADE = "(786) 315-2770"

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")

// Sugiere las actividades del proyecto cuyo nombre (o división) contiene alguna
// de las palabras clave de la inspección.
export function sugerirActividades(
  palabras: string[],
  actividades: { id: string; nombre: string; proceso?: string | null }[]
): string[] {
  const claves = palabras.map(norm)
  return actividades
    .filter((a) => {
      const t = norm(`${a.nombre} ${a.proceso ?? ""}`)
      return claves.some((k) => t.includes(k))
    })
    .map((a) => a.id)
}

// ── Clase de permiso de cada entrada (para emparejar lo leído del PDF) ──
// La tarjeta agrupa las inspecciones por "clase" (ej. BUILDING - 0082 WINDOWS).
const CLASES: Record<string, [Disciplina, string]> = {
  "plumb-012": ["plumbing", "0005"],
  "mech-ac-023": ["mechanical", "0003"], "mech-vent-023": ["mechanical", "0041"],
  "plumb-015": ["plumbing", "0001"], "plumb-018": ["plumbing", "0001"],
  "elec-074": ["electrical", "0001"], "bld-004": ["building", "0002"], "bld-006": ["building", "0002"],
  "elec-006": ["electrical", "0001"], "bld-005": ["building", "0002"], "bld-072": ["building", "0002"],
  "roof-059": ["building", "0092"],
  "mech-ac-002": ["mechanical", "0003"], "mech-heat-002": ["mechanical", "0010"], "mech-vent-002": ["mechanical", "0041"],
  "mech-ac-029": ["mechanical", "0003"], "plumb-002": ["plumbing", "0001"], "elec-002": ["electrical", "0001"],
  "bld-007": ["building", "0002"], "win-007": ["building", "0082"],
  "bld-071": ["building", "0002"], "bld-073": ["building", "0002"],
  "win-001": ["building", "0082"], "roof-001": ["building", "0092"], "gar-001": ["building", "0022"],
  "mech-ac-001": ["mechanical", "0003"], "mech-heat-001": ["mechanical", "0010"], "mech-vent-001": ["mechanical", "0041"],
  "plumb-001": ["plumbing", "0001"], "elec-001": ["electrical", "0001"],
  "bld-108": ["building", "0002"], "bld-001": ["building", "0002"],
}

const soloDigitos = (t: string, largo: number) => t.replace(/\D/g, "").padStart(largo, "0")

// Empareja una inspección leída del PDF con la plantilla (por disciplina + clase + código de 3 dígitos).
export function buscarPlantilla(disciplina: string, clase: string, codigo: string): PlantillaInspeccion | null {
  const d = disciplina.toLowerCase()
  const c = soloDigitos(clase, 4)
  const k = soloDigitos(codigo, 3)
  return (
    PLANTILLA_MIAMI_DADE.find((p) => {
      const cl = CLASES[p.clave]
      return cl && cl[0] === d && cl[1] === c && p.codigo === k
    }) ?? null
  )
}

export function retencionPlantilla(codigo: string): Retencion | null {
  return RETENCIONES_MIAMI_DADE.find((r) => r.codigo === soloDigitos(codigo, 3)) ?? null
}
