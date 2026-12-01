import crypto from "node:crypto";
import { summarizeStockCapital } from "@/lib/admin-dashboard";
import { localDateInput } from "@/lib/admin-date";
import { moneySum } from "@/lib/admin-money";
import { summarizeStockAge } from "@/lib/admin-stock-age";
import { catalogPhotoJpgPath } from "@/lib/photo-archive";

export type PainelCanalStatus = "ativo" | "em_breve";

export type PainelCanalResumo = {
  quantidade: number | null;
  status: PainelCanalStatus;
};

export type PainelVendaMensal = {
  /** Mês de referência em America/Sao_Paulo (`YYYY-MM`). */
  mes: string;
  /** Apenas o total agregado de vendas no mês (sem cliente nem valor individual). */
  quantidade: number;
};

export type PainelUltimoAnunciado = {
  id: string;
  marca: string;
  modelo: string;
  versao: string | null;
  anoModelo: number;
  preco: number;
  /** Caminho relativo público JPEG (`/api/catalog-jpg/...`) ou null se sem capa. */
  fotoUrl: string | null;
};

export type PainelLojaPayload = {
  versao: 1;
  modo: "ao_vivo" | "demo";
  fusoHorario: "America/Sao_Paulo";
  atualizadoEm: string;
  anunciadosNoSite: number;
  estoque: {
    total: number;
    proprios: number;
    consignados: number;
  };
  emPreparacao: {
    total: number;
    prontos: number;
    emPreparo: number;
    postados: number;
  };
  valorVendaEstoque: number;
  vendasNoMes: {
    mesReferencia: string;
    quantidade: number;
    valorTotal: number;
  };
  vendasPorMes: PainelVendaMensal[];
  ultimosAnunciados: PainelUltimoAnunciado[];
  reservados: number;
  paradosMais30Dias: number;
  whatsapp: {
    aguardandoResposta: number | null;
    status: PainelCanalStatus;
  };
  anuncios: {
    site: {
      quantidade: number;
      status: "ativo";
    };
    facebook: PainelCanalResumo;
    olx: PainelCanalResumo;
    instagram: PainelCanalResumo;
  };
};

export type PainelVehicleInput = {
  id: string;
  brand?: string | null;
  model?: string | null;
  version?: string | null;
  yearModel?: number | null;
  coverPhotoId?: string | null;
  status: string;
  price: number;
  consigned: boolean;
  historical?: boolean | null;
  createdAt: Date | string;
  stockEnteredAt?: Date | string | null;
};

export type PainelPreparationInput = {
  ready: boolean;
  posted?: boolean | null;
};

export type PainelMonthSalesInput = {
  count: number;
  revenue: number | null | undefined;
};

export type PainelMonthlySaleInput = {
  mes: string;
  quantidade: number;
};

/**
 * Extrai o token de loja do header Authorization (Bearer) ou X-Painel-Token.
 * Não usa sessão/senha do admin e nunca expõe o valor recebido.
 */
export function extractPainelLojaToken(headers: Headers): string | null {
  const authHeader = headers.get("authorization");
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) {
      const token = match[1].trim();
      if (token.length > 0) return token;
    }
  }

  const customHeader = headers.get("x-painel-token");
  if (customHeader) {
    const token = customHeader.trim();
    if (token.length > 0) return token;
  }

  return null;
}

/**
 * Comparação em tempo constante via hash SHA-256 para evitar vazamento
 * de tamanho ou prefixo do token de loja.
 */
export function verifyPainelLojaToken(
  providedToken: string | null | undefined,
  expectedToken: string | null | undefined,
): boolean {
  const provided = (providedToken ?? "").trim();
  const expected = (expectedToken ?? "").trim();
  if (!provided || !expected) return false;

  const providedHash = crypto.createHash("sha256").update(provided, "utf8").digest();
  const expectedHash = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

const MONTHLY_SERIES_LENGTH = 6;
const RECENT_ANNOUNCED_LIMIT = 4;

/** Gera os últimos N meses (`YYYY-MM`) terminando no mês corrente em America/Sao_Paulo. */
function buildRecentMonthKeys(now: Date, count = MONTHLY_SERIES_LENGTH): string[] {
  const currentKey = localDateInput(now).slice(0, 7);
  const [yearStr, monthStr] = currentKey.split("-");
  const baseYear = Number(yearStr);
  const baseMonth = Number(monthStr);
  const keys: string[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const totalMonths = baseYear * 12 + (baseMonth - 1) - offset;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    keys.push(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`);
  }

  return keys;
}

function cleanPublicLabel(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function safeTimestamp(value: Date | string): number {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Monta o JSON de agregados somente leitura para o painel da loja.
 * Reaproveita as mesmas regras canônicas de `admin-stats.ts`:
 * - Vitrine pública: `status = "disponivel"` e `historical = false`.
 * - Valor de venda do estoque: apenas próprios disponíveis (`consigned = false`), sem preço de compra.
 * - Parados (+30 dias): mesma regra de idade de `summarizeStockAge` (`stockEnteredAt ?? createdAt`).
 * - Vendas no mês e série mensal: referência em `America/Sao_Paulo`, apenas totais agregados.
 * - Preparação em etapas (`emPreparo`, `prontos`, `postados`): mesmo critério de `PreparationVehicle`.
 * - Últimos anunciados: somente campos públicos de vitrine (capa, marca, modelo, versão, ano, preço).
 * - Zero PII, zero placa, zero chassi, zero cliente, zero telefone, zero conversa.
 */
export function buildPainelLojaPayload(input: {
  vehicles: readonly PainelVehicleInput[];
  preparations: readonly PainelPreparationInput[];
  monthSales: PainelMonthSalesInput;
  monthlySales?: readonly PainelMonthlySaleInput[];
  now?: Date;
  modo?: "ao_vivo" | "demo";
}): PainelLojaPayload {
  const now = input.now ?? new Date();
  const modo = input.modo ?? "ao_vivo";

  const availableVehicles = input.vehicles.filter(
    (vehicle) => vehicle.historical !== true && vehicle.status === "disponivel",
  );

  const reservedCount = input.vehicles.filter(
    (vehicle) => vehicle.historical !== true && vehicle.status === "reservado",
  ).length;

  const stockCapital = summarizeStockCapital(
    availableVehicles.map((vehicle) => ({
      price: vehicle.price,
      purchasePrice: null,
      consigned: vehicle.consigned,
      km: 0,
      costsTotal: 0,
      status: vehicle.status,
      historical: vehicle.historical,
    })),
  );

  const stockAge = summarizeStockAge(
    availableVehicles.map((vehicle) => ({
      id: vehicle.id,
      brand: "",
      model: "",
      yearModel: 0,
      status: vehicle.status,
      historical: vehicle.historical,
      createdAt: vehicle.createdAt,
      stockEnteredAt: vehicle.stockEnteredAt ?? null,
    })),
    now,
    0,
  );

  const paradosMais30Dias = stockAge.bands
    .filter((band) => band.id !== "0-30")
    .reduce((sum, band) => sum + band.count, 0);

  let emPreparo = 0;
  let prontos = 0;
  let postados = 0;
  for (const item of input.preparations) {
    if (item.posted === true) postados += 1;
    else if (item.ready) prontos += 1;
    else emPreparo += 1;
  }

  const rawRevenue =
    typeof input.monthSales.revenue === "number" &&
    Number.isFinite(input.monthSales.revenue) &&
    input.monthSales.revenue > 0
      ? input.monthSales.revenue
      : 0;
  const monthRevenue = moneySum([rawRevenue]);
  const monthCount =
    typeof input.monthSales.count === "number" &&
    Number.isFinite(input.monthSales.count) &&
    input.monthSales.count > 0
      ? Math.floor(input.monthSales.count)
      : 0;

  const currentMonthKey = localDateInput(now).slice(0, 7);
  const monthlyMap = new Map<string, number>();
  for (const row of input.monthlySales ?? []) {
    const key = cleanPublicLabel(row.mes);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const qty =
      typeof row.quantidade === "number" &&
      Number.isFinite(row.quantidade) &&
      row.quantidade > 0
        ? Math.floor(row.quantidade)
        : 0;
    monthlyMap.set(key, qty);
  }

  const vendasPorMes: PainelVendaMensal[] = buildRecentMonthKeys(
    now,
    MONTHLY_SERIES_LENGTH,
  ).map((mes) => ({
    mes,
    quantidade:
      monthlyMap.has(mes)
        ? (monthlyMap.get(mes) ?? 0)
        : mes === currentMonthKey
          ? monthCount
          : 0,
  }));

  const ultimosAnunciados: PainelUltimoAnunciado[] = [...availableVehicles]
    .filter(
      (vehicle) =>
        cleanPublicLabel(vehicle.brand).length > 0 &&
        cleanPublicLabel(vehicle.model).length > 0,
    )
    .sort((a, b) => safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt))
    .slice(0, RECENT_ANNOUNCED_LIMIT)
    .map((vehicle) => {
      const marca = cleanPublicLabel(vehicle.brand);
      const modelo = cleanPublicLabel(vehicle.model);
      const versaoLimpa = cleanPublicLabel(vehicle.version);
      const anoModelo =
        typeof vehicle.yearModel === "number" &&
        Number.isFinite(vehicle.yearModel) &&
        vehicle.yearModel > 1900
          ? Math.floor(vehicle.yearModel)
          : 0;
      const preco =
        typeof vehicle.price === "number" &&
        Number.isFinite(vehicle.price) &&
        vehicle.price > 0
          ? moneySum([vehicle.price])
          : 0;
      const coverPhotoId = cleanPublicLabel(vehicle.coverPhotoId);
      const fotoUrl =
        coverPhotoId.length > 0
          ? catalogPhotoJpgPath(vehicle.id, coverPhotoId)
          : null;

      return {
        id: vehicle.id,
        marca,
        modelo,
        versao: versaoLimpa.length > 0 ? versaoLimpa : null,
        anoModelo,
        preco,
        fotoUrl,
      };
    });

  return {
    versao: 1,
    modo,
    fusoHorario: "America/Sao_Paulo",
    atualizadoEm: now.toISOString(),
    anunciadosNoSite: stockCapital.activeCount,
    estoque: {
      total: stockCapital.activeCount,
      proprios: stockCapital.ownedCount,
      consignados: stockCapital.consignedCount,
    },
    emPreparacao: {
      total: emPreparo + prontos + postados,
      prontos,
      emPreparo,
      postados,
    },
    valorVendaEstoque: stockCapital.stockValue,
    vendasNoMes: {
      mesReferencia: currentMonthKey,
      quantidade: monthCount,
      valorTotal: monthRevenue,
    },
    vendasPorMes,
    ultimosAnunciados,
    reservados: reservedCount,
    paradosMais30Dias,
    whatsapp: {
      aguardandoResposta: null,
      status: "em_breve",
    },
    anuncios: {
      site: {
        quantidade: stockCapital.activeCount,
        status: "ativo",
      },
      facebook: {
        quantidade: null,
        status: "em_breve",
      },
      olx: {
        quantidade: null,
        status: "em_breve",
      },
      instagram: {
        quantidade: null,
        status: "em_breve",
      },
    },
  };
}

export type PainelOfflineFailureKind =
  | "none"
  | "not_configured"
  | "unauthorized"
  | "service_unavailable"
  | "http_error"
  | "timeout"
  | "network_error"
  | "invalid_payload";

export type PainelSnapshotState = {
  isOffline: boolean;
  failureKind: PainelOfflineFailureKind;
  payload: PainelLojaPayload | null;
  lastGoodAt: string | null;
  statusNote: string;
};

export type PainelFetchAttemptOutcome =
  | { kind: "ok"; body: unknown }
  | { kind: "http_error"; status: number }
  | { kind: "missing_token" }
  | { kind: "timeout" }
  | { kind: "network_error" }
  | { kind: "invalid_json" };

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Valida estruturalmente o JSON devolvido por GET /api/painel-loja antes de aceitar
 * uma atualização, evitando que respostas vazias (`{}`) ou inválidas zerem o painel.
 */
export function isValidPainelLojaPayload(value: unknown): value is PainelLojaPayload {
  if (!isPlainRecord(value)) return false;
  if (value.versao !== 1) return false;
  if (typeof value.atualizadoEm !== "string" || !Number.isFinite(Date.parse(value.atualizadoEm))) {
    return false;
  }

  if (
    !isNonNegativeFinite(value.anunciadosNoSite) ||
    !isNonNegativeFinite(value.valorVendaEstoque) ||
    !isNonNegativeFinite(value.reservados) ||
    !isNonNegativeFinite(value.paradosMais30Dias)
  ) {
    return false;
  }

  if (!isPlainRecord(value.estoque)) return false;
  if (
    !isNonNegativeFinite(value.estoque.total) ||
    !isNonNegativeFinite(value.estoque.proprios) ||
    !isNonNegativeFinite(value.estoque.consignados)
  ) {
    return false;
  }

  if (!isPlainRecord(value.emPreparacao)) return false;
  if (
    !isNonNegativeFinite(value.emPreparacao.total) ||
    !isNonNegativeFinite(value.emPreparacao.emPreparo) ||
    !isNonNegativeFinite(value.emPreparacao.prontos) ||
    !isNonNegativeFinite(value.emPreparacao.postados)
  ) {
    return false;
  }

  if (!isPlainRecord(value.vendasNoMes)) return false;
  if (
    typeof value.vendasNoMes.mesReferencia !== "string" ||
    !isNonNegativeFinite(value.vendasNoMes.quantidade) ||
    !isNonNegativeFinite(value.vendasNoMes.valorTotal)
  ) {
    return false;
  }

  if (!Array.isArray(value.vendasPorMes) || !Array.isArray(value.ultimosAnunciados)) {
    return false;
  }

  if (!isPlainRecord(value.whatsapp) || !isPlainRecord(value.anuncios)) {
    return false;
  }

  if (
    !isPlainRecord(value.anuncios.site) ||
    !isPlainRecord(value.anuncios.facebook) ||
    !isPlainRecord(value.anuncios.olx) ||
    !isPlainRecord(value.anuncios.instagram)
  ) {
    return false;
  }

  return true;
}

/**
 * Aplica o resultado de uma consulta ao painel preservando sempre o último snapshot bom
 * e o horário da última leitura em falhas de rede, timeout, 401/503, token ausente ou JSON inválido.
 */
export function applyPainelLojaFetchAttempt(
  previous: PainelSnapshotState,
  outcome: PainelFetchAttemptOutcome,
): PainelSnapshotState {
  if (outcome.kind === "ok") {
    if (isValidPainelLojaPayload(outcome.body)) {
      return {
        isOffline: false,
        failureKind: "none",
        payload: outcome.body,
        lastGoodAt: outcome.body.atualizadoEm,
        statusNote: "Conectado ao vivo",
      };
    }

    return {
      isOffline: true,
      failureKind: "invalid_payload",
      payload: previous.payload,
      lastGoodAt: previous.lastGoodAt,
      statusNote: "Resposta da loja em formato inesperado.",
    };
  }

  if (outcome.kind === "missing_token") {
    return {
      isOffline: true,
      failureKind: "not_configured",
      payload: previous.payload,
      lastGoodAt: previous.lastGoodAt,
      statusNote: "Token local do painel não configurado.",
    };
  }

  if (outcome.kind === "timeout") {
    return {
      isOffline: true,
      failureKind: "timeout",
      payload: previous.payload,
      lastGoodAt: previous.lastGoodAt,
      statusNote: "A loja demorou para responder.",
    };
  }

  if (outcome.kind === "invalid_json") {
    return {
      isOffline: true,
      failureKind: "invalid_payload",
      payload: previous.payload,
      lastGoodAt: previous.lastGoodAt,
      statusNote: "Não foi possível ler os dados enviados pela loja.",
    };
  }

  if (outcome.kind === "http_error") {
    if (outcome.status === 401 || outcome.status === 403) {
      return {
        isOffline: true,
        failureKind: "unauthorized",
        payload: previous.payload,
        lastGoodAt: previous.lastGoodAt,
        statusNote: "Acesso recusado pela loja. Confira o token do painel.",
      };
    }

    if (outcome.status >= 500) {
      return {
        isOffline: true,
        failureKind: "service_unavailable",
        payload: previous.payload,
        lastGoodAt: previous.lastGoodAt,
        statusNote: "Servidor da loja temporariamente indisponível.",
      };
    }

    return {
      isOffline: true,
      failureKind: "http_error",
      payload: previous.payload,
      lastGoodAt: previous.lastGoodAt,
      statusNote: `Não foi possível consultar a loja agora (HTTP ${outcome.status}).`,
    };
  }

  return {
    isOffline: true,
    failureKind: "network_error",
    payload: previous.payload,
    lastGoodAt: previous.lastGoodAt,
    statusNote: "Sem conexão com o servidor da loja.",
  };
}
