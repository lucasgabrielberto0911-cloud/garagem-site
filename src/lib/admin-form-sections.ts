/**
 * Seções e etapas do formulário de anúncio no painel (cadastro e edição).
 * Os dois fluxos seguem o mesmo mapa de 4 etapas:
 * 1. Dados do veículo (identificação + ficha técnica)
 * 2. Fotos e vídeo
 * 3. Preço e anúncio (preço/status/cidade/destaque/consignado + legenda + uso interno no cadastro)
 * 4. Revisar e publicar
 */

export type VehicleFormSectionId =
  | "identificacao"
  | "ficha"
  | "fotos"
  | "essencial"
  | "itens"
  | "operacao";

export type VehicleWizardStep = 1 | 2 | 3 | 4;

export type VehicleStepParam = "dados" | "fotos" | "preco" | "revisar";

export const SECTIONS_BY_STEP: Record<VehicleWizardStep, VehicleFormSectionId[]> = {
  1: ["identificacao", "ficha"],
  2: ["fotos"],
  3: ["essencial", "itens", "operacao"],
  4: [],
};

export type VehicleFormMode = "create" | "edit";

export const VEHICLE_FORM_SECTIONS: ReadonlyArray<{
  id: VehicleFormSectionId;
  label: string;
  nav: string;
  createOnly?: boolean;
}> = [
  { id: "identificacao", label: "Identificação", nav: "Veículo" },
  { id: "ficha", label: "Ficha técnica", nav: "Ficha" },
  { id: "fotos", label: "Fotos e vídeo", nav: "Fotos" },
  { id: "essencial", label: "Preço e anúncio", nav: "Preço e anúncio" },
  { id: "itens", label: "Legenda do anúncio", nav: "Legenda" },
  {
    id: "operacao",
    label: "Uso interno",
    nav: "Uso interno",
    createOnly: true,
  },
];

/**
 * Resolve a etapa inicial do formulário conforme o modo e os parâmetros de URL.
 * - Cadastro novo sempre começa em Dados do veículo (etapa 1).
 * - Edição abre por padrão em Preço e anúncio (etapa 3, mais usada no dia a dia).
 * - `?etapa=fotos` (ou o legado `?view=fotos`) abre direto em Fotos e vídeo (etapa 2).
 */
export function resolveInitialVehicleStep(
  mode: VehicleFormMode,
  params?: { etapa?: string | null; view?: string | null },
): VehicleWizardStep {
  const etapa = params?.etapa?.trim().toLowerCase();
  if (etapa === "dados" || etapa === "1") return 1;
  if (etapa === "fotos" || etapa === "2") return 2;
  if (etapa === "preco" || etapa === "3") return 3;
  if (etapa === "revisar" || etapa === "4") return 4;
  if (params?.view?.trim().toLowerCase() === "fotos") return 2;
  return mode === "edit" ? 3 : 1;
}

export function vehicleFormSections(mode: VehicleFormMode) {
  return VEHICLE_FORM_SECTIONS.filter(
    (section) => mode === "create" || !section.createOnly,
  );
}

const FIELD_SECTION: Record<string, VehicleFormSectionId> = {
  brand: "identificacao",
  model: "identificacao",
  version: "identificacao",
  color: "identificacao",
  plate: "identificacao",
  category: "identificacao",
  price: "essencial",
  status: "essencial",
  locationCity: "essencial",
  featured: "essencial",
  photos: "fotos",
  year: "ficha",
  yearModel: "ficha",
  km: "ficha",
  fuel: "ficha",
  transmission: "ficha",
  engine: "ficha",
  doors: "ficha",
  plateEnd: "ficha",
  warranty: "ficha",
  inspection: "ficha",
  description: "itens",
  accessories: "itens",
  purchasePrice: "operacao",
};

export function sectionForField(field: string): VehicleFormSectionId | null {
  return FIELD_SECTION[field] ?? null;
}

/** Seções com erro, na ordem em que aparecem na tela. */
export function sectionsWithErrors(
  errors: Record<string, string | undefined>,
): VehicleFormSectionId[] {
  const hit = new Set<VehicleFormSectionId>();
  for (const [field, message] of Object.entries(errors)) {
    if (!message) continue;
    const section = sectionForField(field);
    if (section) hit.add(section);
  }
  return VEHICLE_FORM_SECTIONS.map((section) => section.id).filter((id) =>
    hit.has(id),
  );
}

function compact(parts: Array<string | null | undefined | false>) {
  return parts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" · ");
}

export function identitySummary(input: {
  brand: string;
  model: string;
  version?: string | null;
  color?: string | null;
  plate?: string | null;
}) {
  const name = compact([`${input.brand} ${input.model}`.trim()]);
  return (
    compact([name, input.version, input.color, input.plate]) ||
    "Preencher marca e modelo"
  );
}

export function fichaSummary(input: {
  year: string | number;
  yearModel: string | number;
  km: string;
  transmission?: string | null;
  fuel?: string | null;
}) {
  const years =
    input.year && input.yearModel ? `${input.year}/${input.yearModel}` : "";
  const km = input.km ? `${input.km} km` : "";
  return (
    compact([years, km, input.transmission, input.fuel]) || "Ano, km, câmbio"
  );
}

export function descriptionSummary(text: string, max = 70) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Sem texto";
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function accessoriesSummary(items: string[], max = 3) {
  if (items.length === 0) return "Nenhum item marcado";
  const head = items.slice(0, max).join(", ");
  return items.length > max ? `${head} +${items.length - max}` : head;
}
