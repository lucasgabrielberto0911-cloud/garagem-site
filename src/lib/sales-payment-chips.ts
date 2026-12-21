/**
 * Normaliza `Sale.paymentMethod` (tanto valores simples do formulário quanto
 * resumos combinados gerados por `summarizeContractPayments`) em etiquetas curtas
 * em sentence case para a tabela e os cards mobile, preservando o texto completo
 * para o painel expansível de detalhes.
 */

export type SalePaymentChipKind =
  | "pix"
  | "financiamento"
  | "troca"
  | "carta_credito"
  | "consorcio"
  | "promissoria"
  | "cartao"
  | "sinal"
  | "dinheiro"
  | "historico"
  | "outro";

export type SalePaymentChip = {
  key: string;
  kind: SalePaymentChipKind;
  label: string;
  amount: string | null;
  chipText: string;
  rawSegment: string;
  hasExtraDetail: boolean;
};

export type ParsedSalePayment = {
  chips: SalePaymentChip[];
  visibleChips: SalePaymentChip[];
  overflowCount: number;
  hasExpandableDetails: boolean;
  fullText: string;
};

export const MAX_VISIBLE_PAYMENT_CHIPS = 3;

const TRAILING_AMOUNT_RE = /\((R\$\s*[\d.,]+)\)\s*$/i;

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function compactMoney(rawAmount: string): string {
  const cleaned = rawAmount.replace(/\s+/g, " ").trim();
  return cleaned.endsWith(",00") ? cleaned.slice(0, -3) : cleaned;
}

function sentenceCase(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "Outro";
  // Se estiver todo em caixa alta, converte para sentence case.
  if (trimmed === trimmed.toUpperCase() && /[A-ZÀ-Ý]/.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function detectKindAndLabel(segmentWithoutAmount: string): {
  kind: SalePaymentChipKind;
  label: string;
  prefixRe: RegExp | null;
} {
  const norm = normalizeText(segmentWithoutAmount);

  if (norm === "troca + valor" || norm.startsWith("troca + valor")) {
    return { kind: "troca", label: "Troca + valor", prefixRe: /^troca\s*\+\s*valor/i };
  }
  if (/^carta\s+de\s+credito\b/.test(norm)) {
    return { kind: "carta_credito", label: "Carta de crédito", prefixRe: /^carta\s+de\s+cr[eé]dito/i };
  }
  if (/^financiamento\b/.test(norm)) {
    return { kind: "financiamento", label: "Financiamento", prefixRe: /^financiamento/i };
  }
  if (/^troca\b/.test(norm)) {
    return { kind: "troca", label: "Troca", prefixRe: /^troca/i };
  }
  if (/^promissoria\b/.test(norm)) {
    return { kind: "promissoria", label: "Promissória", prefixRe: /^promiss[oó]ria/i };
  }
  if (/^consorcio\b/.test(norm)) {
    return { kind: "consorcio", label: "Consórcio", prefixRe: /^cons[oó]rcio/i };
  }
  if (/^cartao\b/.test(norm)) {
    return { kind: "cartao", label: "Cartão", prefixRe: /^cart[aã]o/i };
  }
  if (/^sinal\b/.test(norm)) {
    return { kind: "sinal", label: "Sinal", prefixRe: /^sinal/i };
  }
  if (/^dinheiro\b/.test(norm)) {
    return { kind: "dinheiro", label: "Dinheiro", prefixRe: /^dinheiro/i };
  }
  if (
    /^a\s+vista\b/.test(norm) ||
    /^pix\b/.test(norm) ||
    norm.includes("pix/dinheiro") ||
    norm.includes("vista/pix")
  ) {
    return {
      kind: "pix",
      label: "PIX/À vista",
      prefixRe: /^(?:[àa]\s*vista\s*(?:\/\s*pix|\(pix\/dinheiro\))?|pix)/i,
    };
  }
  if (/^historico\b/.test(norm)) {
    return { kind: "historico", label: "Histórico", prefixRe: /^hist[oó]rico/i };
  }

  const short = sentenceCase(segmentWithoutAmount);
  const label = short.length > 24 ? `${short.slice(0, 23).trimEnd()}…` : short;
  return { kind: "outro", label, prefixRe: null };
}

function splitPaymentSegments(raw: string): string[] {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (normalizeText(clean) === "troca + valor") {
    return [clean];
  }
  return clean
    .split(/\s+\+\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseSalePaymentChips(raw: string): ParsedSalePayment {
  const fullText = raw.replace(/\s+/g, " ").trim();
  const segments = splitPaymentSegments(fullText);

  if (segments.length === 0) {
    const fallback: SalePaymentChip = {
      key: "outro-0",
      kind: "outro",
      label: "Não informado",
      amount: null,
      chipText: "Não informado",
      rawSegment: "",
      hasExtraDetail: false,
    };
    return {
      chips: [fallback],
      visibleChips: [fallback],
      overflowCount: 0,
      hasExpandableDetails: false,
      fullText: "",
    };
  }

  const chips: SalePaymentChip[] = segments.map((segment, index) => {
    const amountMatch = segment.match(TRAILING_AMOUNT_RE);
    const amount = amountMatch?.[1] ? compactMoney(amountMatch[1]) : null;
    const withoutAmount = amountMatch
      ? segment.slice(0, amountMatch.index).trim()
      : segment;

    const { kind, label, prefixRe } = detectKindAndLabel(withoutAmount);
    const remainder = prefixRe
      ? withoutAmount.replace(prefixRe, "").replace(/^[\s:–—-]+/, "").trim()
      : withoutAmount.length > 24
        ? withoutAmount
        : "";

    const hasExtraDetail = remainder.length > 0;
    const chipText = amount ? `${label} · ${amount}` : label;

    return {
      key: `${kind}-${index}`,
      kind,
      label,
      amount,
      chipText,
      rawSegment: segment,
      hasExtraDetail,
    };
  });

  const visibleChips = chips.slice(0, MAX_VISIBLE_PAYMENT_CHIPS);
  const overflowCount = Math.max(0, chips.length - MAX_VISIBLE_PAYMENT_CHIPS);
  const hasExpandableDetails =
    overflowCount > 0 || chips.some((chip) => chip.hasExtraDetail);

  return {
    chips,
    visibleChips,
    overflowCount,
    hasExpandableDetails,
    fullText,
  };
}

/**
 * Compatibiliza o filtro de forma de pagamento (ex.: "Financiamento", "Carta de crédito",
 * "À vista (Pix/dinheiro)") tanto com strings simples quanto com pagamentos combinados.
 */
export function matchesSalePaymentFilter(
  paymentMethod: string,
  filterValue: string,
): boolean {
  if (!filterValue) return true;
  if (paymentMethod === filterValue) return true;

  const filterKind = detectKindAndLabel(filterValue).kind;
  const parsed = parseSalePaymentChips(paymentMethod);
  if (filterKind === "outro") {
    return normalizeText(paymentMethod).includes(normalizeText(filterValue));
  }
  return parsed.chips.some((chip) => chip.kind === filterKind);
}
