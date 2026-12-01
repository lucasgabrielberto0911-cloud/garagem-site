import { embedNvidia, rerankNvidia } from "@/lib/admin-ai/nvidia-client";
import {
  redactPersonNamesForSearch,
  redactPurchaseText,
} from "@/lib/admin-ai/redact";
import { formatCurrencyBRL, formatNumberBR } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import {
  PUBLIC_SITEMAP_VEHICLE_WHERE,
  isPublicStockVehicle,
  isSoldOrAwaitingDelivery,
} from "@/lib/public-stock";
import { site } from "@/lib/site";
import {
  buildVehicleFullLabel,
  resolveTransmission,
} from "@/lib/vehicle-display";
import { vehiclePath } from "@/lib/vehicle-slug";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const RERANK_TOP_K = 10;

export class SimilarVehiclesInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimilarVehiclesInputError";
  }
}

export class SimilarVehiclesNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimilarVehiclesNotFoundError";
  }
}

/**
 * Campos estritamente públicos do anúncio: nunca inclui placa, chassi, RENAVAM,
 * FIPE, preço de compra, cidade interna (`locationCity`) ou dados de cliente.
 */
export const PUBLIC_SIMILAR_VEHICLE_SELECT = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  fuel: true,
  transmission: true,
  color: true,
  engine: true,
  doors: true,
  description: true,
  accessories: true,
  status: true,
  historical: true,
} as const;

export type PublicSimilarVehicleRow = {
  id: string;
  category: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  km: number;
  price: number;
  fuel: string;
  transmission: string;
  color: string | null;
  engine: string | null;
  doors: number | null;
  description: string | null;
  accessories: string[];
  status: string;
  historical: boolean;
};

export type SimilarVehicleOutput = {
  id: string;
  title: string;
  price: number;
  year: number;
  yearModel: number;
  km: number;
  transmission: string;
  url: string;
};

function stripRedactionPlaceholders(value: string): string {
  return value
    .replace(/\[[^\]]+\s+removid[oa]\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Remove qualquer vestígio de dado pessoal (incluindo nomes próprios) antes de enviar texto livre à NVIDIA. */
export function sanitizePublicSearchText(value: string, maxLength = 300): string {
  const withoutControls = value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const redacted = stripRedactionPlaceholders(redactPurchaseText(withoutControls));
  const withoutNames = redactPersonNamesForSearch(redacted)
    .replace(/(?:^|[\s])[,;:]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return withoutNames.slice(0, maxLength);
}

export function parseSimilarVehiclesInput(raw: unknown): {
  query: string;
  vehicleId: string | null;
  limit: number;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SimilarVehiclesInputError("Corpo da requisição inválido.");
  }
  const body = raw as Record<string, unknown>;
  const rawQuery = typeof body.query === "string" ? body.query : "";
  const query = sanitizePublicSearchText(rawQuery, 300);
  const vehicleId =
    typeof body.vehicleId === "string" && body.vehicleId.trim()
      ? body.vehicleId.trim().slice(0, 64)
      : null;

  if (!query && !vehicleId) {
    throw new SimilarVehiclesInputError(
      "Informe um texto de busca de veículo ou um vehicleId do estoque.",
    );
  }

  let limit = DEFAULT_LIMIT;
  if (body.limit !== undefined && body.limit !== null) {
    const parsed = Number(body.limit);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new SimilarVehiclesInputError("Limite inválido.");
    }
    limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(parsed)));
  }

  return { query, vehicleId, limit };
}

/**
 * Monta texto público da ficha para Embed + Rerank.
 * Nunca inclui preço de veículo vendido, cidade interna nem dados privados.
 */
export function buildPublicVehiclePassage(
  vehicle: PublicSimilarVehicleRow,
): string {
  const title = buildVehicleFullLabel(vehicle);
  const transmission = resolveTransmission(
    vehicle.version,
    vehicle.transmission,
  );
  const isSold = isSoldOrAwaitingDelivery(vehicle.status);
  const parts = [
    title,
    vehicle.category === "moto" ? "Moto" : "Carro",
    `Ano ${vehicle.year}/${vehicle.yearModel}`,
    `Câmbio ${transmission}`,
    vehicle.fuel ? `Combustível ${vehicle.fuel}` : "",
    vehicle.engine ? `Motor ${vehicle.engine}` : "",
    vehicle.color ? `Cor ${vehicle.color}` : "",
    vehicle.doors ? `${vehicle.doors} portas` : "",
    `${formatNumberBR(vehicle.km)} km`,
    !isSold && vehicle.price > 0 ? `Preço ${formatCurrencyBRL(vehicle.price)}` : "",
    vehicle.accessories.length
      ? `Itens: ${vehicle.accessories.slice(0, 12).join(", ")}`
      : "",
    vehicle.description
      ? sanitizePublicSearchText(vehicle.description.slice(0, 240), 240)
      : "",
  ].filter(Boolean);

  return stripRedactionPlaceholders(
    redactPurchaseText(
      parts
        .join(" · ")
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    ),
  ).slice(0, 900);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const av = a[i]!;
    const bv = b[i]!;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export async function findSimilarPublicVehicles(
  rawInput: unknown,
): Promise<{ ok: true; items: SimilarVehicleOutput[] }> {
  const { query, vehicleId, limit } = parseSimilarVehiclesInput(rawInput);

  let referencePassage = "";
  if (vehicleId) {
    const reference = await prisma.vehicle.findFirst({
      where: {
        id: vehicleId,
        ...PUBLIC_SITEMAP_VEHICLE_WHERE,
      },
      select: PUBLIC_SIMILAR_VEHICLE_SELECT,
    });
    if (!reference || !isPublicStockVehicle(reference)) {
      if (!query) {
        throw new SimilarVehiclesNotFoundError(
          "Veículo de referência não encontrado.",
        );
      }
    } else {
      referencePassage = buildPublicVehiclePassage(reference);
    }
  }

  const searchQuery = [query, referencePassage].filter(Boolean).join(" · ").slice(0, 1000);
  if (!searchQuery) {
    throw new SimilarVehiclesInputError(
      "Informe um texto de busca de veículo ou um vehicleId válido.",
    );
  }

  const available = await prisma.vehicle.findMany({
    where: {
      ...PUBLIC_SITEMAP_VEHICLE_WHERE,
      ...(vehicleId ? { id: { not: vehicleId } } : {}),
    },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    select: PUBLIC_SIMILAR_VEHICLE_SELECT,
  });

  if (available.length === 0) {
    return { ok: true, items: [] };
  }

  const passages = available.map((vehicle) => buildPublicVehiclePassage(vehicle));
  const [[queryVector], passageVectors] = await Promise.all([
    embedNvidia([searchQuery], "query"),
    embedNvidia(passages, "passage"),
  ]);

  const scored = available.map((vehicle, idx) => ({
    vehicle,
    passage: passages[idx]!,
    similarity: cosineSimilarity(queryVector!, passageVectors[idx]!),
  }));
  scored.sort((a, b) => b.similarity - a.similarity);

  const shortlist = scored.slice(0, Math.min(scored.length, Math.max(limit, RERANK_TOP_K)));
  const reranked = await rerankNvidia(
    searchQuery,
    shortlist.map((entry) => entry.passage),
  );

  const baseUrl = site.url.replace(/\/$/, "");
  const ordered = reranked.slice(0, limit).map(({ index }) => {
    const vehicle = shortlist[index]!.vehicle;
    return {
      id: vehicle.id,
      title: buildVehicleFullLabel(vehicle),
      price: vehicle.price,
      year: vehicle.year,
      yearModel: vehicle.yearModel,
      km: vehicle.km,
      transmission: resolveTransmission(vehicle.version, vehicle.transmission),
      url: `${baseUrl}${vehiclePath(vehicle)}`,
    };
  });

  return { ok: true, items: ordered };
}
