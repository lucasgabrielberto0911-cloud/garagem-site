import { isSoldOrAwaitingDelivery } from "@/lib/public-stock";

export type PromoBadgePreset =
  | "none"
  | "acabou_de_chegar"
  | "baixou_preco"
  | "garantia_3_meses";

export const PROMO_BADGE_OPTIONS: ReadonlyArray<{
  value: PromoBadgePreset;
  label: string;
  canvasText: string;
}> = [
  { value: "none", label: "Nenhum", canvasText: "" },
  {
    value: "acabou_de_chegar",
    label: "Acabou de chegar",
    canvasText: "ACABOU DE CHEGAR",
  },
  {
    value: "baixou_preco",
    label: "Baixou o preço",
    canvasText: "BAIXOU O PREÇO",
  },
  {
    value: "garantia_3_meses",
    label: "Garantia 3 meses",
    canvasText: "GARANTIA 3 MESES",
  },
] as const;

export type PromoHookPreset = "novidade" | "oportunidade" | "entregue";

export const PROMO_HOOK_OPTIONS: ReadonlyArray<{
  value: PromoHookPreset;
  label: string;
}> = [
  { value: "novidade", label: "Novidade" },
  { value: "oportunidade", label: "Oportunidade" },
  { value: "entregue", label: "Mais um entregue" },
] as const;

export const PROMO_WHATSAPP_UTM = {
  utm_source: "whatsapp",
  utm_medium: "status",
  utm_campaign: "kit_divulgacao",
} as const;

/**
 * Converte a opção de selo configurável (ou o booleano/texto legado do Story V2)
 * no texto final exibido nas artes. Veículos vendidos ou aguardando entrega
 * jamais exibem selo comercial.
 */
export function resolvePromoBadgeText(
  badge: PromoBadgePreset | boolean | string | null | undefined,
  isSold: boolean,
  sanitize: (raw: string) => string = (raw) => raw.trim(),
): string {
  if (isSold || !badge || badge === "none") return "";
  if (badge === true || badge === "acabou_de_chegar") {
    return "ACABOU DE CHEGAR";
  }
  if (badge === "baixou_preco") {
    return "BAIXOU O PREÇO";
  }
  if (badge === "garantia_3_meses") {
    return "GARANTIA 3 MESES";
  }
  return sanitize(badge).toLocaleUpperCase("pt-BR");
}

export function resolveDefaultPromoHook(isSold: boolean): PromoHookPreset {
  return isSold ? "entregue" : "novidade";
}

export function shouldHidePromoPrice(
  status?: string | null,
  hook?: PromoHookPreset | null,
): boolean {
  return isSoldOrAwaitingDelivery(status) || hook === "entregue";
}

export function resolveVehicleEmoji(category?: string | null): "🏍️" | "🚗" {
  return category?.trim().toLowerCase() === "moto" ? "🏍️" : "🚗";
}

export function appendPromoUtm(
  url: string,
  utm: Readonly<Record<string, string>> = PROMO_WHATSAPP_UTM,
): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    for (const [key, value] of Object.entries(utm)) {
      parsed.searchParams.set(key, value);
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export function resolvePromoBadgeFromLegacy(
  badge: PromoBadgePreset | undefined,
  arrivalTag: boolean | undefined,
  defaultArrivalTag: boolean,
  isSold: boolean,
): PromoBadgePreset {
  if (isSold) return "none";
  if (badge !== undefined) return badge;
  if (arrivalTag !== undefined) {
    return arrivalTag ? "acabou_de_chegar" : "none";
  }
  return defaultArrivalTag ? "acabou_de_chegar" : "none";
}
