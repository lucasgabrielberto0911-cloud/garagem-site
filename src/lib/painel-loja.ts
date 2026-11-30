import crypto from "node:crypto";
import { summarizeStockCapital } from "@/lib/admin-dashboard";
import { localDateInput } from "@/lib/admin-date";
import { moneySum } from "@/lib/admin-money";
import { summarizeStockAge } from "@/lib/admin-stock-age";

export type PainelCanalStatus = "ativo" | "em_breve";

export type PainelCanalResumo = {
  quantidade: number | null;
  status: PainelCanalStatus;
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
  };
  valorVendaEstoque: number;
  vendasNoMes: {
    mesReferencia: string;
    quantidade: number;
    valorTotal: number;
  };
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
  status: string;
  price: number;
  consigned: boolean;
  historical?: boolean | null;
  createdAt: Date | string;
  stockEnteredAt?: Date | string | null;
};

export type PainelPreparationInput = {
  ready: boolean;
};

export type PainelMonthSalesInput = {
  count: number;
  revenue: number | null | undefined;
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

/**
 * Monta o JSON de agregados somente leitura para o painel da loja.
 * Reaproveita as mesmas regras canônicas de `admin-stats.ts`:
 * - Vitrine pública: `status = "disponivel"` e `historical = false`.
 * - Valor de venda do estoque: apenas próprios disponíveis (`consigned = false`), sem preço de compra.
 * - Parados (+30 dias): mesma regra de idade de `summarizeStockAge` (`stockEnteredAt ?? createdAt`).
 * - Vendas no mês: referência em `America/Sao_Paulo`.
 * - Zero PII, zero placa, zero cliente, zero conversa.
 */
export function buildPainelLojaPayload(input: {
  vehicles: readonly PainelVehicleInput[];
  preparations: readonly PainelPreparationInput[];
  monthSales: PainelMonthSalesInput;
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

  let prontos = 0;
  let emPreparo = 0;
  for (const item of input.preparations) {
    if (item.ready) prontos += 1;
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
      total: prontos + emPreparo,
      prontos,
      emPreparo,
    },
    valorVendaEstoque: stockCapital.stockValue,
    vendasNoMes: {
      mesReferencia: localDateInput(now).slice(0, 7),
      quantidade: monthCount,
      valorTotal: monthRevenue,
    },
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
