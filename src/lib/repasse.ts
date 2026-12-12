import { parseVehicleCustomerIds } from "@/lib/admin-commercial";
import { isValidPlate, normalizePlate, resolvePlateEnd } from "@/lib/format";

/**
 * Status dedicado para veículos vendidos em regime de repasse (sem anúncio no site,
 * sem garantia contratual, fora do estoque público, placar e metas).
 * Combinado com `Vehicle.historical = true`, cria dupla barreira sem exigir migração.
 */
export const REPASSE_STATUS = "repasse" as const;

export const REPASSE_ADMIN_BLOCK_MESSAGE =
  "Este veículo é de repasse. Use a aba Repasse (/admin/repasse) para consultar, editar ou excluir.";

export const REPASSE_CONTRACT_KIND = "contrato-repasse" as const;
export const REPASSE_RECEIPT_KIND = "recibo-repasse" as const;
export const REPASSE_DOCUMENT_KINDS = [
  REPASSE_CONTRACT_KIND,
  REPASSE_RECEIPT_KIND,
] as const;

export type RepasseBuyerProfile = "consumidor" | "lojista";

export const REPASSE_BUYER_PROFILES: ReadonlyArray<{
  id: RepasseBuyerProfile;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "consumidor",
    label: "Consumidor final (pessoa física)",
    shortLabel: "Consumidor final",
    description:
      "Exige CPF válido. Sem garantia contratual, com ciência do estado, oportunidade de vistoria e preço abaixo de mercado, preservando apenas a garantia legal irrenunciável do CDC para vícios ocultos.",
  },
  {
    id: "lojista",
    label: "Empresa / revendedor (lojista)",
    shortLabel: "Lojista / revendedor",
    description:
      "Exige CNPJ válido. Negócio empresarial/civil entre revendedores, venda no estado e sem garantia, regido pelo Código Civil (arts. 441 a 446), sem incidência do CDC.",
  },
];

export const DEFAULT_REPASSE_FUEL = "Flex";
export const DEFAULT_REPASSE_TRANSMISSION = "Manual";

export const REPASSE_FUEL_OPTIONS = [
  "Flex",
  "Gasolina",
  "Diesel",
  "Álcool",
  "Híbrido",
  "Elétrico",
  "GNV/Flex",
] as const;

export const REPASSE_TRANSMISSION_OPTIONS = [
  "Manual",
  "Automático",
  "Automatizado",
  "CVT",
] as const;

export const REPASSE_CONDITION_MAX = 2000;

export function isRepasseStatus(status?: string | null): boolean {
  return status === REPASSE_STATUS;
}

export function isRepasseVehicle(vehicle?: {
  status?: string | null;
} | null): boolean {
  return Boolean(vehicle && vehicle.status === REPASSE_STATUS);
}

export function isRepasseDocumentKind(kind?: string | null): boolean {
  return kind === REPASSE_CONTRACT_KIND || kind === REPASSE_RECEIPT_KIND;
}

export function parseRepasseBuyerProfile(raw: unknown): RepasseBuyerProfile {
  return raw === "lojista" ? "lojista" : "consumidor";
}

export function repasseBuyerProfileLabel(profile?: string | null): string {
  return profile === "lojista" ? "Lojista / revendedor" : "Consumidor final";
}

/**
 * Filtro único para consultas públicas de veículo por ID (ficha, foto-jpg, story, funil):
 * impede vazamento de veículos históricos e de repasse mesmo em rotas que aceitam vendidos.
 */
export const NON_REPASSE_PUBLIC_VEHICLE_WHERE = {
  historical: false,
  status: { not: REPASSE_STATUS },
} as const;

/** Filtro para resolução de veículo de interesse/troca no site: exclui vendidos, históricos e repasses. */
export const PUBLIC_INTEREST_VEHICLE_WHERE: {
  historical: false;
  status: { notIn: string[] };
} = {
  historical: false,
  status: { notIn: ["vendido", REPASSE_STATUS] },
};

/** Filtro para excluir veículos de repasse em consultas administrativas de estoque/catálogo. */
export const NON_REPASSE_VEHICLE_WHERE = {
  status: { not: REPASSE_STATUS },
} as const;

/** Filtro para excluir vendas de repasse de contagens públicas, placar, metas e listagem de Vendas. */
export const NON_REPASSE_SALE_WHERE = {
  vehicle: {
    status: { not: REPASSE_STATUS },
  },
} as const;

/** Filtro exclusivo para consultas da aba Repasse (/admin/repasse). */
export const REPASSE_SALE_WHERE = {
  vehicle: {
    status: REPASSE_STATUS,
  },
} as const;

export type RepasseVehicleInput = {
  brand: string;
  model: string;
  version?: string | null;
  year: number | string;
  yearModel: number | string;
  color?: string | null;
  plate: string;
  renavam?: string | null;
  chassis?: string | null;
  km: number | string;
  fuel?: string | null;
  transmission?: string | null;
  conditionNotes?: string | null;
};

export type ValidatedRepasseVehicle = {
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  color: string | null;
  plate: string;
  plateEnd: string | null;
  renavam: string | null;
  chassis: string | null;
  km: number;
  fuel: string;
  transmission: string;
  conditionNotes: string;
};

export type RepasseVehicleValidationResult =
  | { ok: true; value: ValidatedRepasseVehicle }
  | { ok: false; field: string; message: string };

function parseIntField(raw: number | string): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.trunc(raw) : Number.NaN;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return Number.NaN;
  return Number.parseInt(digits, 10);
}

/** Valida os dados do veículo cadastrado manualmente na aba Repasse, reaproveitando placa/chassi/RENAVAM. */
export function validateRepasseVehicleInput(
  input: RepasseVehicleInput,
  now = new Date(),
): RepasseVehicleValidationResult {
  const brand = (input.brand ?? "").trim().slice(0, 60);
  if (!brand) {
    return { ok: false, field: "brand", message: "Informe a marca do veículo de repasse." };
  }

  const model = (input.model ?? "").trim().slice(0, 80);
  if (!model) {
    return { ok: false, field: "model", message: "Informe o modelo do veículo de repasse." };
  }

  const versionRaw = (input.version ?? "").trim().slice(0, 80);
  const version = versionRaw || null;

  const currentYear = now.getUTCFullYear();
  const year = parseIntField(input.year);
  if (!Number.isInteger(year) || year < 1950 || year > currentYear + 1) {
    return {
      ok: false,
      field: "year",
      message: `Informe um ano de fabricação válido (entre 1950 e ${currentYear + 1}).`,
    };
  }

  const yearModel = parseIntField(input.yearModel);
  if (!Number.isInteger(yearModel) || yearModel < 1950 || yearModel > currentYear + 2) {
    return {
      ok: false,
      field: "yearModel",
      message: `Informe um ano modelo válido (entre 1950 e ${currentYear + 2}).`,
    };
  }
  if (yearModel < year) {
    return {
      ok: false,
      field: "yearModel",
      message: "O ano modelo não pode ser menor que o ano de fabricação.",
    };
  }

  const plateRaw = (input.plate ?? "").trim();
  if (!plateRaw) {
    return {
      ok: false,
      field: "plate",
      message: "Informe a placa do veículo (ABC1D23 ou ABC-1234).",
    };
  }
  if (!isValidPlate(plateRaw)) {
    return {
      ok: false,
      field: "plate",
      message: "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).",
    };
  }
  const plate = normalizePlate(plateRaw);
  const plateEnd = resolvePlateEnd(plate) || null;

  const ids = parseVehicleCustomerIds({
    chassis: input.chassis ?? "",
    renavam: input.renavam ?? "",
  });
  if (ids.error) {
    const field = ids.error.toLowerCase().includes("renavam") ? "renavam" : "chassis";
    return { ok: false, field, message: ids.error };
  }

  const km = parseIntField(input.km);
  if (!Number.isInteger(km) || km < 0 || km > 999_999) {
    return {
      ok: false,
      field: "km",
      message: "Informe uma quilometragem válida (entre 0 e 999.999 km).",
    };
  }

  const color = (input.color ?? "").trim().slice(0, 40) || null;
  const fuel = (input.fuel ?? "").trim().slice(0, 40) || DEFAULT_REPASSE_FUEL;
  const transmission =
    (input.transmission ?? "").trim().slice(0, 40) || DEFAULT_REPASSE_TRANSMISSION;

  const conditionNotes = (input.conditionNotes ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (conditionNotes.length > REPASSE_CONDITION_MAX) {
    return {
      ok: false,
      field: "conditionNotes",
      message: `As observações do estado do veículo podem ter no máximo ${REPASSE_CONDITION_MAX.toLocaleString("pt-BR")} caracteres.`,
    };
  }

  return {
    ok: true,
    value: {
      brand,
      model,
      version,
      year,
      yearModel,
      color,
      plate,
      plateEnd,
      renavam: ids.renavam || null,
      chassis: ids.chassis || null,
      km,
      fuel,
      transmission,
      conditionNotes,
    },
  };
}
