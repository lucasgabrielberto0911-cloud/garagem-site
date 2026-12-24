/**
 * Bloco único da ficha do veículo (perto do CTA).
 * Garantia: texto oficial da loja — cobertura comercial de motor e câmbio.
 * O restante ainda se edita em Admin → Site.
 * Não inventar documentação, vistoria, direito do CDC ou custo que a loja não confirmou.
 */

/**
 * Texto público da vistoria da loja.
 * Tom de consultor: o que a loja confere, sem aviso de documento oficial.
 */
export const STORE_INSPECTION_BODY =
  "Antes de anunciar, a gente vistoria cada veículo. Confere óleo, fluidos e a condição geral — é assim com todo seminovo do estoque.";

export const STORE_INSPECTION_BODY_ELECTRIC =
  "Antes de anunciar, a gente vistoria cada veículo elétrico. Confere bateria de tração, sistema de recarga, freios, pneus e a condição geral — é assim com todo seminovo do estoque.";

const LEGACY_STORE_INSPECTION =
  /checagem interna de proced[eê]ncia/i;

const ELECTRIC_ACCESSORY_NOISE =
  /\b(?:direcao\s+eletrica|vidros?\s+eletric[oa]s?|travas?\s+eletric[oa]s?|retrovisor(?:es)?\s+eletric[oa]s?|partida\s+eletrica|bancos?\s+eletric[oa]s?|teto\s+eletrico|freio\s+de\s+estacionamento\s+eletrico)\b/gi;

function foldVehicleText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

/**
 * Identifica veículo 100% elétrico para não exibir textos de carro a combustão
 * ("confere óleo", "motor e câmbio"). Híbridos, flex e combustão retornam false.
 */
export function isElectricVehicle(
  input?: {
    fuel?: string | null;
    version?: string | null;
    engine?: string | null;
  } | null,
): boolean {
  if (!input) return false;
  const fuel = foldVehicleText(input.fuel);
  if (fuel) {
    if (/\b(?:hibrid|flex|gasolina|etanol|alcool|diesel|gnv)\w*/.test(fuel)) {
      return false;
    }
    return /\beletric\w*/.test(fuel);
  }
  const fallback = foldVehicleText(`${input.version ?? ""} ${input.engine ?? ""}`).replace(
    ELECTRIC_ACCESSORY_NOISE,
    " ",
  );
  if (/\b(?:hibrid|flex|gasolina|etanol|alcool|diesel|gnv)\w*/.test(fallback)) {
    return false;
  }
  return /\beletric[oa]\b/.test(fallback);
}

/** Frase antiga do anúncio / painel que pedia desculpa por não ser laudo. */
export function isLegacyStoreInspectionCopy(value: string) {
  return LEGACY_STORE_INSPECTION.test(value);
}

/** Tira só a frase de documento oficial. O restante do texto fica. */
export function withoutInspectionDisclaimer(value: string) {
  const kept = value
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !/documento oficial/i.test(sentence));
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Texto da vistoria na ficha pública.
 * Vazio ou o parágrafo antigo (com ou sem o aviso) vira o texto positivo.
 * Para elétricos, evita mencionar óleo e usa a checagem específica do conjunto elétrico.
 */
export function publicStoreInspectionText(
  value: string | null | undefined,
  options?: { electric?: boolean },
) {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  const fallback = options?.electric
    ? STORE_INSPECTION_BODY_ELECTRIC
    : STORE_INSPECTION_BODY;
  if (!text || isLegacyStoreInspectionCopy(text)) return fallback;
  if (
    options?.electric &&
    (text === STORE_INSPECTION_BODY || /\b[oó]leo\b/i.test(text))
  ) {
    return STORE_INSPECTION_BODY_ELECTRIC;
  }
  return withoutInspectionDisclaimer(text) || fallback;
}

/** Texto oficial da garantia — ficha, FAQ e defaults do painel. */
export const STORE_WARRANTY = {
  title: "Garantia de 3 meses (motor e câmbio)",
  summary:
    "Garantia comercial de 3 meses para motor e câmbio em todos os seminovos.",
  body:
    "Todo seminovo passa por checagem na loja antes do anúncio. A loja oferece garantia comercial de 3 meses para motor e câmbio. Desgaste natural, mau uso e itens de manutenção (pneus, pastilhas, filtros) ficam de fora. Detalhes do seu caso: WhatsApp.",
} as const;

/**
 * Neutraliza referências a "carros" para "veículos" (texto válido para carros e motos).
 * Quando `isMoto` é true, também neutraliza formas singulares ("deste carro", "o carro", etc.).
 */
export function neutralizeVehicleCopy(
  value: string,
  options?: { isMoto?: boolean },
): string {
  if (!value) return value;
  let result = value.replace(/\b([Cc])arros\b/g, (_, first: string) =>
    first === "C" ? "Veículos" : "veículos",
  );
  if (options?.isMoto) {
    result = result.replace(
      /\b([Dd]este|[Dd]esse|[Nn]este|[Nn]esse|[Dd]o|[Nn]o|[Aa]o|[Pp]elo|[Cc]ada|[Uu]m|[Oo])\s+carro\b/g,
      "$1 veículo",
    );
  }
  return result;
}
/** Texto oficial da garantia para veículos 100% elétricos. */
export const STORE_WARRANTY_ELECTRIC = {
  title: "Garantia de 3 meses (conjunto elétrico)",
  summary:
    "Garantia comercial de 3 meses para o conjunto de tração elétrica.",
  body:
    "Todo seminovo passa por checagem na loja antes do anúncio. A loja oferece garantia comercial de 3 meses para o conjunto de tração elétrica (motor elétrico e inversor). Desgaste natural, mau uso e itens de manutenção (pneus, pastilhas, filtros de cabine) ficam de fora. Detalhes do seu caso: WhatsApp.",
} as const;

export const STORE_WARRANTY_EXCLUSIONS_ELECTRIC =
  "A garantia comercial de 3 meses cobre o conjunto de tração elétrica. Desgaste natural, mau uso e peças de manutenção (pneus, pastilhas, filtros de cabine etc.) ficam de fora.";

/** Linha de garantia da ficha: a do veículo, quando cadastrada, ou a padrão da loja. */
export function vehicleWarrantyNote(
  warranty: string | null | undefined,
  options?: { electric?: boolean; isMoto?: boolean },
) {
  const own = warranty?.trim();
  if (own) return `Garantia deste veículo: ${neutralizeVehicleCopy(own, options)}`;
  return options?.electric ? STORE_WARRANTY_ELECTRIC.title : STORE_WARRANTY.title;
}

/**
 * Adapta o bloco de condições da loja para veículos elétricos, removendo
 * referências de combustão ("confere óleo", "motor e câmbio") quando aplicável.
 */
export function adaptVehicleConditionsForVehicle(
  conditions: VehicleConditionsContent,
  options: { electric?: boolean; vehicleWarranty?: string | null; isMoto?: boolean } = {},
): VehicleConditionsContent {
  conditions = {
    title: neutralizeVehicleCopy(conditions.title, options),
    intro: neutralizeVehicleCopy(conditions.intro, options),
    items: conditions.items.map((item) => ({
      ...item,
      text: neutralizeVehicleCopy(item.text, options),
    })),
  };
  if (!options.electric) return conditions;
  const hasOwnWarranty = Boolean(options.vehicleWarranty?.trim());
  const title = /motor\s+e\s+c[aâ]mbio/i.test(conditions.title)
    ? STORE_WARRANTY_ELECTRIC.title
    : conditions.title;
  const intro = /motor\s+e\s+c[aâ]mbio|\b[oó]leo\b/i.test(conditions.intro)
    ? STORE_WARRANTY_ELECTRIC.body
    : conditions.intro;
  const items = conditions.items.map((item) => {
    const label = item.label.toLocaleLowerCase("pt-BR");
    if (label === "vistoria da loja") {
      return {
        ...item,
        text: publicStoreInspectionText(item.text, { electric: true }),
      };
    }
    if (
      label === "garantia" &&
      !hasOwnWarranty &&
      /motor\s+e\s+c[aâ]mbio/i.test(item.text)
    ) {
      return { ...item, text: STORE_WARRANTY_ELECTRIC.summary };
    }
    if (
      label === "o que a garantia não cobre" &&
      /motor\s+e\s+c[aâ]mbio/i.test(item.text)
    ) {
      return { ...item, text: STORE_WARRANTY_EXCLUSIONS_ELECTRIC };
    }
    return item;
  });
  return { title, intro, items };
}

/** Parágrafo antigo que amarrava a garantia a uma “revisão completa”. */
const LEGACY_STORE_WARRANTY =
  /revis[aã]o completa antes de chegar at[eé] voc[eê]/i;

export function isLegacyStoreWarrantyCopy(value: string | null | undefined) {
  return LEGACY_STORE_WARRANTY.test((value ?? "").replace(/\s+/g, " "));
}

export type ConditionItem = {
  label: string;
  text: string;
};

export type VehicleConditionsContent = {
  title: string;
  intro: string;
  items: ConditionItem[];
};

export const DEFAULT_VEHICLE_CONDITIONS: VehicleConditionsContent = {
  title: STORE_WARRANTY.title,
  intro: STORE_WARRANTY.body,
  items: [
    {
      label: "Garantia",
      text: STORE_WARRANTY.summary,
    },
    {
      label: "Documentação e transferência",
      text: "Combinamos a transferência pelo WhatsApp. Custos de Detran, despachante e deslocamento variam por caso — não há taxa fixa no site. Confirme com o consultor antes de fechar.",
    },
    {
      label: "Vistoria da loja",
      text: STORE_INSPECTION_BODY,
    },
    {
      label: "Entrega",
      text: "Atendemos Linhares, Aracruz e Grande Vitória: combinamos visita, entrega ou retirada pelo WhatsApp. Não publicamos valor de frete — depende da cidade e do veículo.",
    },
    {
      label: "O que a garantia não cobre",
      text: "A garantia comercial de 3 meses cobre motor e câmbio. Desgaste natural, mau uso e peças de manutenção (pneus, pastilhas, filtros etc.) ficam de fora.",
    },
  ],
};

/** @deprecated Use DEFAULT_VEHICLE_CONDITIONS ou getVehicleConditions(). */
export const VEHICLE_CONDITIONS = DEFAULT_VEHICLE_CONDITIONS;

export function isPlaceholderCopy(value: string) {
  return value.includes("PREENCHER") || value.includes("[");
}

export function publishedConditionItems(items: ConditionItem[]) {
  return items.filter(
    (item) => item.label.trim() && item.text.trim() && !isPlaceholderCopy(item.text),
  );
}
