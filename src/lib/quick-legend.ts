import { parseMoneyBR } from "./admin-money";
import { parseVehicleKm } from "./admin-vehicle-fields";
import {
  LEGEND_FIELDS,
  fold,
  type LegendData,
  type LegendField,
  type LegendParseResult,
} from "./legend-parser";

export function sameLegendFieldValue(
  field: LegendField,
  a: string,
  b: string,
): boolean {
  if (field === "price") return parseMoneyBR(a) === parseMoneyBR(b);
  if (field === "km") return parseVehicleKm(a) === parseVehicleKm(b);
  return fold(a.trim()) === fold(b.trim());
}

export function sameLegendAccessories(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  const norm = (items: readonly string[]) =>
    items.map((item) => fold(item.trim())).sort();
  const left = norm(a);
  const right = norm(b);
  return left.every((item, index) => item === right[index]);
}

export type QuickLegendFieldConflict = {
  kind: "field";
  field: LegendField;
  label: string;
  incoming: string;
  current: string;
};

export type QuickLegendDescriptionConflict = {
  kind: "description";
  label: "Descrição";
  incoming: string;
  current: string;
};

export type QuickLegendAccessoriesConflict = {
  kind: "accessories";
  label: "Opcionais";
  incoming: string[];
  current: string[];
};

export type QuickLegendConflict =
  | QuickLegendFieldConflict
  | QuickLegendDescriptionConflict
  | QuickLegendAccessoriesConflict;

/**
 * Calcula divergências entre a legenda colada no atalho da etapa Dados e os
 * valores já presentes no formulário (cadastro ou edição).
 */
export function findQuickLegendConflicts(input: {
  detectedData: LegendData;
  detectedDescription: string;
  detectedAccessories: string[];
  currentData: Record<LegendField, string>;
  currentDescription: string;
  currentAccessories: string[];
}): QuickLegendConflict[] {
  const conflicts: QuickLegendConflict[] = [];
  for (const [field, label] of Object.entries(LEGEND_FIELDS) as Array<
    [LegendField, string]
  >) {
    const incoming = input.detectedData[field];
    const current = input.currentData[field];
    if (incoming && current && !sameLegendFieldValue(field, incoming, current)) {
      conflicts.push({ kind: "field", field, label, incoming, current });
    }
  }
  if (
    input.detectedDescription.trim() &&
    input.currentDescription.trim() &&
    fold(input.detectedDescription.trim()) !==
      fold(input.currentDescription.trim())
  ) {
    conflicts.push({
      kind: "description",
      label: "Descrição",
      incoming: input.detectedDescription,
      current: input.currentDescription,
    });
  }
  if (
    input.detectedAccessories.length > 0 &&
    input.currentAccessories.length > 0 &&
    !sameLegendAccessories(input.detectedAccessories, input.currentAccessories)
  ) {
    conflicts.push({
      kind: "accessories",
      label: "Opcionais",
      incoming: input.detectedAccessories,
      current: input.currentAccessories,
    });
  }
  return conflicts;
}

export type LegendAutoFilledState = {
  data: Partial<Record<LegendField, string>>;
  description: string | undefined;
  accessories: string[] | undefined;
};

export type LegendMergeResult = {
  fieldUpdates: Partial<Record<LegendField, string>>;
  descriptionUpdate: string | undefined;
  accessoriesUpdate: string[] | undefined;
  nextAuto: LegendAutoFilledState;
  changed: boolean;
};

/**
 * Decide quais campos da legenda colada entram automaticamente sem sobrescrever
 * valores já preenchidos pelo usuário.
 * - Valor vazio/ausente na legenda nova nunca apaga um campo já preenchido.
 * - Campos editados manualmente (ausentes em `auto.data`) nunca são sobrescritos.
 * - Quando `preserveExistingText` é true (atalho da etapa Dados), descrição e
 *   opcionais já preenchidos também são preservados até confirmação explícita
 *   ("Usar valor da legenda"), e texto/opcionais ausentes nunca apagam o existente.
 */
export function computeLegendMerge(input: {
  parsed: LegendParseResult;
  currentData: Record<LegendField, string>;
  currentDescription: string;
  currentAccessories: readonly string[];
  auto: LegendAutoFilledState;
  preserveExistingText?: boolean;
}): LegendMergeResult {
  const {
    parsed,
    currentData,
    currentDescription,
    currentAccessories,
    auto,
    preserveExistingText = false,
  } = input;

  const nextAuto: LegendAutoFilledState = {
    data: { ...auto.data },
    description: auto.description,
    accessories: auto.accessories,
  };
  let descriptionUpdate: string | undefined;
  let accessoriesUpdate: string[] | undefined;
  let changed = false;

  if (preserveExistingText) {
    if (
      parsed.description.trim() &&
      (!currentDescription.trim() || currentDescription === auto.description)
    ) {
      descriptionUpdate = parsed.description;
      nextAuto.description = parsed.description;
      changed = true;
    }
    const sameAutoAccessories =
      auto.accessories !== undefined &&
      sameLegendAccessories(currentAccessories, auto.accessories);
    if (
      parsed.accessories.length > 0 &&
      (currentAccessories.length === 0 || sameAutoAccessories)
    ) {
      accessoriesUpdate = parsed.accessories;
      nextAuto.accessories = parsed.accessories;
      changed = true;
    }
  } else {
    descriptionUpdate = parsed.description;
    accessoriesUpdate = parsed.accessories;
    nextAuto.description = undefined;
    nextAuto.accessories = undefined;
    changed = true;
  }

  const fieldUpdates: Partial<Record<LegendField, string>> = {};
  for (const key of Object.keys(currentData)) {
    const field = key as LegendField;
    const incoming = parsed.data[field];
    // Legenda colada nunca deve apagar um campo já preenchido com valor vazio/ausente.
    if (!incoming || !incoming.trim()) continue;

    const currentValue = currentData[field];
    const isEmpty = !currentValue.trim();
    const isAutoOwned =
      auto.data[field] !== undefined && currentValue === auto.data[field];

    if (isEmpty || isAutoOwned) {
      fieldUpdates[field] = incoming;
      nextAuto.data[field] = incoming;
      changed = true;
    }
  }

  return {
    fieldUpdates,
    descriptionUpdate,
    accessoriesUpdate,
    nextAuto,
    changed,
  };
}
