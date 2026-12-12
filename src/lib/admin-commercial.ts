import { formatAdminMoney, moneyDifference, moneySum } from "./admin-money";

export type ContractPaymentMethod = "pix" | "financiamento" | "troca" | "cartao" | "sinal" | "promissoria" | "carta_credito";

export const CONTRACT_PAYMENT_METHODS: { id: ContractPaymentMethod; label: string }[] = [
  { id: "pix", label: "À vista/PIX" },
  { id: "financiamento", label: "Financiamento" },
  { id: "carta_credito", label: "Carta de crédito" },
  { id: "troca", label: "Troca (carro na troca)" },
  { id: "cartao", label: "Cartão" },
  { id: "sinal", label: "Sinal" },
  { id: "promissoria", label: "Promissória" },
];

export type ContractPromissoryNote = { id: string; number: number; amount: number; dueDate: string };

export type ContractPaymentItem = {
  method: ContractPaymentMethod;
  amount: number;
  bank?: string;
  downPayment?: number;
  installments?: number;
  installmentAmount?: number;
  tradeVehicle?: string;
  tradePlate?: string;
  signalDate?: string;
  administrator?: string;
  expectedDate?: string;
  /** Valor total da carta de crédito contemplada (quando maior ou igual ao valor usado na venda). */
  totalLetterAmount?: number;
  noteIds?: string[];
  notes?: ContractPromissoryNote[];
};

export type EarlyReleaseCreditLetter = {
  totalAmount?: number;
  usedAmount: number;
  administrator?: string;
  expectedDate?: string;
};

/** Condições adicionais de entrega/liberação antecipada do veículo antes da quitação integral. */
export type EarlyReleaseConditions = {
  releaseDate: string;
  paidAmount: number;
  remainingAmount: number;
  retainCrvUntilSettlement: boolean;
  fallbackDays?: number;
  creditLetter?: EarlyReleaseCreditLetter;
};

const ISO_CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SUMMARY_MAX = 200;

/** Remove caracteres de formato/bidi, troca controles/quebras por espaço, colapsa espaços e aplica trim/limite. */
export function sanitizeContractPaymentText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\p{Cf}+/gu, "")
    .replace(/[\r\n\t\u2028\u2029\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/** Valida um item de financiamento no fluxo novo de venda (cliente e servidor). */
export function validateNewFinancingPayment(
  payment: Pick<ContractPaymentItem, "bank" | "installments" | "installmentAmount">,
): string | null {
  const bank = sanitizeContractPaymentText(payment.bank, 160);
  if (bank.length < 2) {
    return "Financiamento: informe o banco (mínimo 2 caracteres).";
  }
  if (bank.length > 120) {
    return "Financiamento: informe o banco com até 120 caracteres.";
  }
  if (
    typeof payment.installments !== "number" ||
    !Number.isInteger(payment.installments) ||
    payment.installments < 1 ||
    payment.installments > 120
  ) {
    return "Financiamento: informe o número de parcelas (inteiro de 1 a 120).";
  }
  if (
    typeof payment.installmentAmount !== "number" ||
    !Number.isFinite(payment.installmentAmount) ||
    payment.installmentAmount <= 0
  ) {
    return "Financiamento: informe o valor da parcela.";
  }
  return null;
}

/** Indica se a lista de pagamentos possui financiamento com banco e/ou valor da parcela preenchidos. */
export function hasFinancingDetails(payments: ContractPaymentItem[] | undefined): boolean {
  return Boolean(
    payments?.some(
      (item) =>
        item.method === "financiamento" &&
        (Boolean(sanitizeContractPaymentText(item.bank, 160)) ||
          (typeof item.installmentAmount === "number" &&
            Number.isFinite(item.installmentAmount) &&
            item.installmentAmount > 0)),
    ),
  );
}

/** Indica se a lista de pagamentos possui financiamento com número de parcelas preenchido. */
export function hasFinancingInstallments(payments: ContractPaymentItem[] | undefined): boolean {
  return Boolean(
    payments?.some(
      (item) =>
        item.method === "financiamento" &&
        typeof item.installments === "number" &&
        Number.isInteger(item.installments) &&
        item.installments > 0,
    ),
  );
}

export type ReissueFinancingPrevious = {
  /** True se já existe contrato anterior (reemissão); false quando é o primeiro contrato manual. */
  hasPreviousContract?: boolean;
  /** True se o contrato anterior tinha banco e/ou valor da parcela preenchidos. */
  hadDetails: boolean;
  /** True se o contrato anterior tinha número de parcelas preenchido. */
  hadInstallments?: boolean;
};

/**
 * Valida financiamento na emissão/reemissão de contrato:
 * - Sem contrato anterior (primeiro contrato manual): aplica `validateNewFinancingPayment` (banco, parcelas e valor da parcela).
 * - Reemissão cujo contrato anterior tinha banco/parcela: exige banco e valor da parcela.
 * - Reemissão cujo contrato anterior tinha número de parcelas: não permite apagar/zerar as parcelas.
 * - Reemissão de contrato legado sem banco/parcela: aceita ausência total, mas rejeita preenchimento parcial.
 * - Exige tipos numéricos estritos para valores enviados diretamente em JSON (rejeita string/boolean).
 */
export function validateReissueFinancingPayment(
  raw: {
    bank?: unknown;
    installments?: unknown;
    installmentAmount?: unknown;
    rawInstallmentAmount?: string;
    rawInstallments?: string;
  },
  previous: boolean | ReissueFinancingPrevious,
): string | null {
  const opts: Required<ReissueFinancingPrevious> =
    typeof previous === "boolean"
      ? { hasPreviousContract: true, hadDetails: previous, hadInstallments: false }
      : {
          hasPreviousContract: previous.hasPreviousContract ?? true,
          hadDetails: previous.hadDetails,
          hadInstallments: previous.hadInstallments ?? false,
        };

  if (raw.bank !== undefined && raw.bank !== null && typeof raw.bank !== "string") {
    return "Financiamento: informe o banco (mínimo 2 caracteres).";
  }
  const bank = sanitizeContractPaymentText(raw.bank, 160);
  const hasBank = bank.length > 0;

  let installmentAmountNum: number | undefined;
  let hasInstallmentAmount = false;
  if (raw.rawInstallmentAmount !== undefined) {
    const rawInstallmentText = raw.rawInstallmentAmount.trim();
    if (rawInstallmentText !== "") {
      if (
        typeof raw.installmentAmount !== "number" ||
        !Number.isFinite(raw.installmentAmount) ||
        raw.installmentAmount <= 0
      ) {
        return "Financiamento: informe um valor da parcela válido maior que zero.";
      }
      installmentAmountNum = raw.installmentAmount;
      hasInstallmentAmount = true;
    }
  } else if (raw.installmentAmount !== undefined && raw.installmentAmount !== null) {
    if (
      typeof raw.installmentAmount !== "number" ||
      !Number.isFinite(raw.installmentAmount) ||
      raw.installmentAmount < 0
    ) {
      return "Financiamento: informe um valor da parcela válido maior que zero.";
    }
    if (raw.installmentAmount > 0) {
      installmentAmountNum = raw.installmentAmount;
      hasInstallmentAmount = true;
    }
  }

  let installmentsNum: number | undefined;
  let hasInstallments = false;
  if (raw.rawInstallments !== undefined) {
    const rawInstText = raw.rawInstallments.trim();
    if (rawInstText !== "") {
      if (
        typeof raw.installments !== "number" ||
        !Number.isInteger(raw.installments) ||
        raw.installments < 1 ||
        raw.installments > 120
      ) {
        return "Financiamento: informe o número de parcelas (inteiro de 1 a 120).";
      }
      installmentsNum = raw.installments;
      hasInstallments = true;
    }
  } else if (raw.installments !== undefined && raw.installments !== null) {
    if (typeof raw.installments !== "number") {
      return "Financiamento: informe o número de parcelas (inteiro de 1 a 120).";
    }
    if (raw.installments !== 0) {
      if (
        !Number.isInteger(raw.installments) ||
        raw.installments < 1 ||
        raw.installments > 120
      ) {
        return "Financiamento: informe o número de parcelas (inteiro de 1 a 120).";
      }
      installmentsNum = raw.installments;
      hasInstallments = true;
    }
  }

  if (!opts.hasPreviousContract) {
    return validateNewFinancingPayment({
      bank,
      installments: hasInstallments ? installmentsNum : undefined,
      installmentAmount: hasInstallmentAmount ? installmentAmountNum : undefined,
    });
  }

  if (opts.hadDetails) {
    if (!hasBank) {
      return "Financiamento: informe o banco (não é possível apagar os dados do financiamento na reemissão).";
    }
    if (bank.length < 2) {
      return "Financiamento: informe o banco (mínimo 2 caracteres).";
    }
    if (!hasInstallmentAmount) {
      return "Financiamento: informe o valor da parcela (não é possível apagar os dados do financiamento na reemissão).";
    }
  } else {
    if (hasBank && !hasInstallmentAmount) {
      return "Financiamento: informe também o valor da parcela ou deixe banco e valor da parcela em branco.";
    }
    if (!hasBank && hasInstallmentAmount) {
      return "Financiamento: informe também o banco (mínimo 2 caracteres) ou deixe banco e valor da parcela em branco.";
    }
    if (hasBank && bank.length < 2) {
      return "Financiamento: informe o banco (mínimo 2 caracteres).";
    }
  }

  if (opts.hadInstallments && !hasInstallments) {
    return "Financiamento: informe o número de parcelas (não é possível apagar as parcelas do financiamento na reemissão).";
  }

  return null;
}

/** Valida data civil no formato AAAA-MM-DD (sem deslocamento de fuso). */
export function isValidIsoCivilDate(value: string): boolean {
  const match = ISO_CIVIL_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Formata data civil AAAA-MM-DD para dd/mm/aaaa sem passar por Date local. */
export function formatIsoCivilDateBR(value: string): string {
  return isValidIsoCivilDate(value) ? value.split("-").reverse().join("/") : "";
}

/** Frase padrão da carta de crédito para contrato, recibos e ficha do vendido. */
export function formatCartaCreditoPhrase(item: Pick<ContractPaymentItem, "amount" | "administrator" | "expectedDate">): string {
  const amount = formatAdminMoney(item.amount).replace(/\u00a0/g, " ");
  const admin = item.administrator?.trim();
  const dateBR = item.expectedDate ? formatIsoCivilDateBR(item.expectedDate.trim()) : "";
  const parts = [`${amount} mediante carta de crédito de consórcio contemplada`];
  if (admin) parts.push(`administradora ${admin}`);
  if (dateBR) parts.push(`liberação prevista em ${dateBR}`);
  return parts.join(", ");
}

/** Verifica se a entrada bruta de pagamentos contém carta de crédito com data prevista malformada. */
export function hasInvalidCartaCreditoDate(rawPayments: unknown): boolean {
  if (!Array.isArray(rawPayments)) return false;
  return rawPayments.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const obj = entry as Record<string, unknown>;
    if (obj.method !== "carta_credito") return false;
    if (obj.expectedDate === undefined || obj.expectedDate === null) return false;
    if (typeof obj.expectedDate !== "string") return true;
    const trimmed = obj.expectedDate.trim();
    return trimmed !== "" && !isValidIsoCivilDate(trimmed);
  });
}

export function matchesSaleDocumentSnapshot(snapshot: unknown, sale: { customerId: string | null; cpf: string; name?: string; phone?: string; rg?: string; address?: string; total: number; payments: ContractPaymentItem[] }): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  const document = snapshot as Record<string, unknown>;
  const sameBuyer = document.customerId != null
    ? document.customerId === sale.customerId && String(document.cpf ?? "").replace(/\D/g, "") === sale.cpf.replace(/\D/g, "")
    : Boolean(sale.cpf) && String(document.cpf ?? "").replace(/\D/g, "") === sale.cpf.replace(/\D/g, "");
  const sameCustomerDetails = ["name", "phone", "rg", "address"].every((field) => {
    const current = sale[field as "name" | "phone" | "rg" | "address"];
    if (current === undefined) return true;
    const saved = field === "name" ? document.customer : document[field];
    const normalize = (value: unknown) => field === "phone" ? String(value ?? "").replace(/\D/g, "") : String(value ?? "").trim();
    return normalize(saved) === normalize(current);
  });
  const snapshotPayments = parseContractPaymentsJson(JSON.stringify(document.payments ?? []));
  const canonicalize = (payment: ContractPaymentItem) => {
    const { signalDate: _signalDate, notes: _notes, noteIds, ...rest } = payment;
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(rest).sort()) {
      const value = rest[key as keyof typeof rest];
      if (value !== undefined && value !== "") normalized[key] = value;
    }
    if (noteIds) normalized.noteIds = [...noteIds].sort();
    return normalized;
  };
  const sortPayments = (payments: ContractPaymentItem[] | undefined) => payments ? payments.map(canonicalize).sort((a, b) => String(a.method).localeCompare(String(b.method))) : undefined;
  return sameBuyer && sameCustomerDetails && Number(document.total ?? document.amount) === sale.total && JSON.stringify(sortPayments(snapshotPayments)) === JSON.stringify(sortPayments(sale.payments));
}

export function matchesSaleReceiptSnapshot(snapshot: unknown, sale: { customerId: string | null; cpf: string; name?: string; phone?: string; rg?: string; address?: string; total: number; payments: ContractPaymentItem[] }): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  const document = snapshot as Record<string, unknown>;
  const signal = sale.payments.find((payment) => payment.method === "sinal");
  return Boolean(signal)
    && matchesSaleDocumentSnapshot({ ...document, payments: [{ method: "sinal", amount: Number(document.amount) }] }, { ...sale, payments: [signal!] })
    && Number(document.total) === sale.total;
}

export function formatContractPaymentRow(item: ContractPaymentItem, receiptRef?: string): string {
  switch (item.method) {
    case "sinal": {
      if (receiptRef) return `(−) Sinal já pago — ${receiptRef}, abatido do preço`;
      const dateStr = item.signalDate
        ? (/^\d{4}-\d{2}-\d{2}/.test(item.signalDate)
          ? item.signalDate.slice(0, 10).split("-").reverse().join("/")
          : item.signalDate)
        : "";
      return `(−) Sinal já pago${dateStr ? ` (${dateStr})` : ""} — recibo de sinal emitido pela VENDEDORA, abatido do preço`;
    }
    case "promissoria":
      return "(−) Promissórias — obrigação representada pelas notas abaixo";
    case "pix":
      return "(−) À vista / PIX";
    case "financiamento": {
      const details = [
        item.bank ? item.bank : "",
        item.installments ? `${item.installments}x${item.installmentAmount ? ` de ${formatAdminMoney(item.installmentAmount)}` : ""}` : "",
      ].filter(Boolean).join(", ");
      return `(−) Financiamento${details ? ` (${details})` : ""} — valor financiado`;
    }
    case "troca": {
      const details = [
        item.tradeVehicle ? item.tradeVehicle : "",
        item.tradePlate ? `placa ${item.tradePlate}` : "",
      ].filter(Boolean).join(" · ");
      return `(−) Troca — veículo na troca${details ? ` (${details})` : ""}`;
    }
    case "cartao":
      return `(−) Cartão${item.installments ? ` (${item.installments}x)` : ""}`;
    case "carta_credito":
      return `(−) ${formatCartaCreditoPhrase(item)}`;
  }
}

function truncateSummaryText(value: string, maxLength: number): string {
  const clean = sanitizeContractPaymentText(value, 160);
  if (!clean || maxLength <= 0) return "";
  if (clean.length <= maxLength) return clean;
  if (maxLength === 1) return "…";
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

export function summarizeContractPayments(items: ContractPaymentItem[]): string {
  const positive = items.filter((item) => item.amount > 0);
  if (positive.length === 0) return "À vista/PIX";

  const render = (freeLimit: number | null, includePlate: boolean, compact: boolean) =>
    positive.map((item) => {
      const val = formatAdminMoney(item.amount);
      switch (item.method) {
        case "pix":
          return `À vista/PIX (${val})`;
        case "financiamento": {
          if (compact) return `Financiamento (${val})`;
          const bank = item.bank
            ? (freeLimit === null ? item.bank : truncateSummaryText(item.bank, freeLimit))
            : "";
          const extra = [
            bank,
            item.installments ? `${item.installments}x${item.installmentAmount ? ` de ${formatAdminMoney(item.installmentAmount)}` : ""}` : "",
            item.downPayment && item.downPayment > 0 ? `entrada ${formatAdminMoney(item.downPayment)}` : "",
          ].filter(Boolean).join(" ");
          return `Financiamento${extra ? ` ${extra}` : ""} (${val})`;
        }
        case "troca": {
          if (compact) return `Troca (${val})`;
          const vehicle = item.tradeVehicle
            ? (freeLimit === null ? item.tradeVehicle : truncateSummaryText(item.tradeVehicle, freeLimit))
            : "";
          const plate = includePlate && item.tradePlate
            ? (freeLimit === null ? item.tradePlate : truncateSummaryText(item.tradePlate, Math.min(16, Math.max(8, freeLimit))))
            : "";
          const extra = [vehicle, plate].filter(Boolean).join(" ");
          return `Troca${extra ? ` ${extra}` : ""} (${val})`;
        }
        case "cartao":
          return `Cartão${!compact && item.installments ? ` ${item.installments}x` : ""} (${val})`;
        case "sinal":
          return `Sinal (${val})`;
        case "promissoria":
          return `Promissória (${val})`;
        case "carta_credito":
          return `Carta de crédito (${val})`;
      }
    }).join(" + ");

  const full = render(null, true, false);
  if (full.length <= SUMMARY_MAX) return full;

  // Trunca campos livres (banco, veículo/placa da troca) com "…" para preservar todos os métodos e valores.
  let lo = 1;
  let hi = 160;
  let best: string | null = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = render(mid, true, false);
    if (candidate.length <= SUMMARY_MAX) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best) return best;

  const withoutFreeKeepPlate = render(0, true, false);
  if (withoutFreeKeepPlate.length <= SUMMARY_MAX) return withoutFreeKeepPlate;

  const withoutFree = render(0, false, false);
  if (withoutFree.length <= SUMMARY_MAX) return withoutFree;

  const compact = render(0, false, true);
  if (compact.length <= SUMMARY_MAX) return compact;

  return compact.slice(0, SUMMARY_MAX);
}

export function parseContractPaymentsJson(raw: string): ContractPaymentItem[] | undefined {
  if (!raw.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;
  const validMethods = new Set<string>(CONTRACT_PAYMENT_METHODS.map((m) => m.id));
  const result: ContractPaymentItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const method = String(obj.method ?? "");
    const amount = Number(obj.amount ?? 0);
    if (!validMethods.has(method) || !Number.isFinite(amount) || amount < 0) {
      if (method === "promissoria") return undefined;
      continue;
    }
    const item: ContractPaymentItem = {
      method: method as ContractPaymentMethod,
      amount: Math.round(amount * 100) / 100,
    };
    if (method === "promissoria") {
      if (amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100)) || Math.abs(amount - item.amount) > 0.000001) return undefined;
      if (!Array.isArray(obj.noteIds) || obj.noteIds.length < 1 || obj.noteIds.length > 60
        || obj.noteIds.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id))
        || new Set(obj.noteIds).size !== obj.noteIds.length) return undefined;
      item.noteIds = [...obj.noteIds] as string[];
      // Os detalhes são preenchidos pelo servidor; o parser conserva snapshots já emitidos.
      if (Array.isArray(obj.notes) && obj.notes.every((note) => note && typeof note === "object")) item.notes = obj.notes.map((note) => ({ id: String(note.id), number: Number(note.number), amount: Number(note.amount), dueDate: String(note.dueDate) }));
    }
    const bank = sanitizeContractPaymentText(obj.bank, 160);
    if (bank) item.bank = bank;
    if (typeof obj.downPayment === "number" && Number.isFinite(obj.downPayment) && obj.downPayment > 0) {
      item.downPayment = Math.round(obj.downPayment * 100) / 100;
    }
    if (typeof obj.installments === "number" && Number.isInteger(obj.installments) && obj.installments > 0 && obj.installments <= 120) {
      item.installments = obj.installments;
    }
    if (typeof obj.installmentAmount === "number" && Number.isFinite(obj.installmentAmount) && obj.installmentAmount > 0) {
      item.installmentAmount = Math.round(obj.installmentAmount * 100) / 100;
    }
    const tradeVehicle = sanitizeContractPaymentText(obj.tradeVehicle, 120);
    if (tradeVehicle) item.tradeVehicle = tradeVehicle;
    const tradePlate = sanitizeContractPaymentText(obj.tradePlate, 16);
    if (tradePlate) item.tradePlate = tradePlate;
    if (typeof obj.signalDate === "string" && obj.signalDate.trim()) item.signalDate = obj.signalDate.trim().slice(0, 32);
    if (method === "carta_credito") {
      const administrator = sanitizeContractPaymentText(obj.administrator, 120);
      if (administrator) item.administrator = administrator;
      if (typeof obj.expectedDate === "string") {
        const candidate = obj.expectedDate.trim();
        if (isValidIsoCivilDate(candidate)) item.expectedDate = candidate;
      }
      if (
        typeof obj.totalLetterAmount === "number" &&
        Number.isFinite(obj.totalLetterAmount) &&
        obj.totalLetterAmount > 0
      ) {
        item.totalLetterAmount = Math.round(obj.totalLetterAmount * 100) / 100;
      }
    }
    if (item.amount > 0 || (item.downPayment && item.downPayment > 0)) {
      result.push(item);
    }
  }
  return result.length > 0 ? result : undefined;
}

export function sumContractPayments(items: ContractPaymentItem[]): number {
  return moneySum(items.flatMap((item) => {
    const list = [item.amount > 0 ? item.amount : 0];
    if (item.method === "financiamento" && item.downPayment && item.downPayment > 0) {
      list.push(item.downPayment);
    }
    return list;
  }));
}

export const ENTRY_ITEMS = ["Pneus", "Freios", "Suspensão", "Motor", "Câmbio", "Fluidos", "Lataria", "Pintura", "Interior", "Elétrica", "Documentação", "Laudo cautelar", "Chave reserva", "Manual"] as const;
export const FINANCE_STATUSES = ["simulacao", "enviada", "aprovada", "recusada"] as const;
export const AFTER_SALE = [
  { kind: "entrega", days: 0, label: "Entrega" },
  { kind: "satisfacao", days: 7, label: "Satisfação e avaliação Google" },
  { kind: "documentacao", days: 30, label: "Documentação" },
  { kind: "revisao", days: 180, label: "Revisão" },
] as const;

export function simulateFinancing(price: number, down: number, rate: number, months: number) {
  if (![price, down, rate, months].every(Number.isFinite) || price <= 0 || down < 0 || down >= price || rate < 0 || rate > 10 || !Number.isInteger(months) || months < 1 || months > 120) throw new Error("Informe valor, entrada, taxa mensal de 0 a 10% e prazo de 1 a 120 meses.");
  const principal = moneyDifference(price, down);
  const interest = rate / 100;
  const installment = Math.round((interest === 0 ? principal / months : principal * interest / (1 - Math.pow(1 + interest, -months))) * 100) / 100;
  return { principal, installment, total: moneySum([down, installment * months]), interest: moneyDifference(installment * months, principal) };
}

export function suggestPrice(input: { price: number; purchase: number | null; costs: number; days: number; margin: number; consigned: boolean }) {
  if (input.consigned || input.purchase == null || input.purchase <= 0) return null;
  const floor = moneySum([input.purchase, input.costs, input.margin]);
  const reduction = input.days >= 90 ? 0.05 : input.days >= 60 ? 0.03 : input.days >= 30 ? 0.01 : 0;
  const price = Math.round(Math.max(floor, input.price * (1 - reduction)) * 100) / 100;
  return { price, floor, difference: moneyDifference(price, input.price) };
}

export function afterSaleMessage(kind: string, name: string, vehicle: string, googleUrl?: string | null) {
  const greeting = `Oi, ${name}!`;
  if (kind === "entrega") return `Parabéns, ${name}! O seu ${vehicle} já está com você. Obrigado por confiar na Garagem! Se precisar de ajuda depois da compra, estou por aqui.`;
  if (kind === "satisfacao") return `${greeting} Passaram 7 dias da entrega. Está tudo certo com o ${vehicle}? Se precisar de ajuda, fala comigo.${googleUrl ? ` Se puder, deixe uma avaliação no Google para ajudar a Garagem: ${googleUrl}` : ""}`;
  if (kind === "documentacao") return `${greeting} Já passou um mês desde a compra do ${vehicle}. Se tiver alguma dúvida sobre documentação, contrato, pagamento ou quitação, me chama. — Garagem`;
  return `${greeting} Lembrete de manutenção: por volta de 6 meses ou 10 mil km, vale conferir a revisão do ${vehicle} — óleo, filtros, pneus, freios e fluidos. O manual do veículo é a referência. — Garagem`;
}

/** Com sinal persistido (recibo da reserva), a lista de pagamentos deve trazer exatamente esse sinal. */
export function signalMismatch(items: ContractPaymentItem[], signalAmount: number): string | undefined {
  const listed = moneySum(items.filter((i) => i.method === "sinal").map((i) => i.amount));
  if (signalAmount > 0 && Math.abs(listed - signalAmount) > 0.01) {
    return `O sinal nas formas de pagamento (${formatAdminMoney(listed)}) deve ser igual ao sinal já pago (${formatAdminMoney(signalAmount)}).`;
  }
  return undefined;
}

export function signalExceedsTotal(signalAmount: number, total: number) {
  return signalAmount > total;
}

/** Entrada equivalente para a simulação: tudo que não é financiado (total − valor financiado). */
export function financingSimulationDown(total: number, items: ContractPaymentItem[]): number | undefined {
  const financed = moneySum(items.filter((i) => i.method === "financiamento").map((i) => i.amount));
  return financed > 0 && financed < total ? moneyDifference(total, financed) : undefined;
}

/** Normaliza e valida chassi (17 alfanuméricos), RENAVAM (11 dígitos) e RG (até 20 caracteres). Vazio é permitido. */
export function parseVehicleCustomerIds(input: { chassis?: string; renavam?: string; rg?: string }): { chassis: string; renavam: string; rg: string; error?: string } {
  const chassis = (input.chassis ?? "").replace(/[\s.-]/g, "").toUpperCase();
  const renavam = (input.renavam ?? "").replace(/\D/g, "");
  const rg = (input.rg ?? "").trim();
  let error: string | undefined;
  if (chassis && !/^[A-Z0-9]{17}$/.test(chassis)) error = "Chassi deve ter 17 caracteres (letras e números).";
  else if (renavam && renavam.length !== 11) error = "RENAVAM deve ter 11 dígitos.";
  else if (rg.length > 20) error = "RG deve ter até 20 caracteres.";
  return { chassis, renavam, rg, error };
}

/** Campo ausente mantém o valor salvo; campo enviado (mesmo vazio) o substitui. */
export function resolveIdField(sent: boolean, value: string, saved: string | null | undefined): string {
  return sent ? value : saved || "";
}

/** Soma o valor já pago até a liberação (PIX, sinal, troca, cartão e entrada do financiamento). */
export function defaultEarlyReleasePaidAmount(items: ContractPaymentItem[]): number {
  const parts: number[] = [];
  for (const item of items) {
    if (
      item.method === "pix" ||
      item.method === "sinal" ||
      item.method === "troca" ||
      item.method === "cartao"
    ) {
      if (item.amount > 0) parts.push(item.amount);
    } else if (item.method === "financiamento" && item.downPayment && item.downPayment > 0) {
      parts.push(item.downPayment);
    }
  }
  return moneySum(parts);
}

/** Valida valor total da carta de crédito quando informado (deve ser >= valor usado na venda). */
export function validateCartaCreditoTotalAmount(
  payment: Pick<ContractPaymentItem, "amount" | "totalLetterAmount">,
): string | null {
  if (payment.totalLetterAmount === undefined || payment.totalLetterAmount === null) {
    return null;
  }
  if (
    typeof payment.totalLetterAmount !== "number" ||
    !Number.isFinite(payment.totalLetterAmount) ||
    payment.totalLetterAmount <= 0
  ) {
    return "Carta de crédito: informe um valor total da carta válido maior que zero.";
  }
  if (payment.amount > payment.totalLetterAmount + 0.001) {
    return "Carta de crédito: o valor usado na venda não pode superar o valor total da carta.";
  }
  return null;
}

/**
 * Valida e normaliza os dados de liberação antecipada do veículo (cliente e servidor).
 * Quando desativada (`null`, `undefined` ou `enabled === false`), retorna `{ ok: true, value: undefined }`.
 */
export function parseAndValidateEarlyRelease(
  raw: unknown,
  total: number,
  payments: ContractPaymentItem[],
): { ok: true; value: EarlyReleaseConditions | undefined } | { ok: false; message: string } {
  if (raw === null || raw === undefined || raw === false) {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "Liberação antecipada: dados inválidos." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled === false) {
    return { ok: true, value: undefined };
  }

  const releaseDate = typeof obj.releaseDate === "string" ? obj.releaseDate.trim() : "";
  if (!releaseDate || !isValidIsoCivilDate(releaseDate)) {
    return {
      ok: false,
      message: "Liberação antecipada: informe uma data válida de liberação do veículo.",
    };
  }

  const paidNum = Number(obj.paidAmount);
  if (!Number.isFinite(paidNum) || paidNum < 0) {
    return {
      ok: false,
      message: "Liberação antecipada: informe um valor já pago válido (zero ou positivo).",
    };
  }
  const paidAmount = Math.round(paidNum * 100) / 100;
  if (!(total > 0) || paidAmount >= total - 0.001) {
    return {
      ok: false,
      message:
        "Liberação antecipada: o valor já pago deve ser menor que o valor total da venda para haver saldo restante.",
    };
  }

  const remainingAmount = Math.round((total - paidAmount) * 100) / 100;
  if (obj.remainingAmount !== undefined && obj.remainingAmount !== null) {
    const sentRemaining = Number(obj.remainingAmount);
    if (!Number.isFinite(sentRemaining) || Math.abs(sentRemaining - remainingAmount) > 0.01) {
      return {
        ok: false,
        message:
          "Liberação antecipada: a soma do valor já pago com o saldo restante deve fechar com o total da venda.",
      };
    }
  }

  const retainCrvUntilSettlement =
    typeof obj.retainCrvUntilSettlement === "boolean"
      ? obj.retainCrvUntilSettlement
      : true;

  let fallbackDays: number | undefined;
  if (
    obj.fallbackDays !== undefined &&
    obj.fallbackDays !== null &&
    obj.fallbackDays !== ""
  ) {
    const daysNum = Number(obj.fallbackDays);
    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 365) {
      return {
        ok: false,
        message:
          "Liberação antecipada: informe o prazo em dias como um número inteiro entre 1 e 365 (ou deixe em branco).",
      };
    }
    fallbackDays = daysNum;
  }

  const carta = payments.find((item) => item.method === "carta_credito");
  let creditLetter: EarlyReleaseCreditLetter | undefined;
  if (carta) {
    const rawLetter =
      obj.creditLetter && typeof obj.creditLetter === "object"
        ? (obj.creditLetter as Record<string, unknown>)
        : undefined;
    let totalAmount: number | undefined;
    const candidateTotal = rawLetter?.totalAmount ?? carta.totalLetterAmount;
    if (candidateTotal !== undefined && candidateTotal !== null && candidateTotal !== "") {
      const parsedTotal = Number(candidateTotal);
      if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
        return {
          ok: false,
          message:
            "Liberação antecipada: informe um valor total da carta de crédito válido maior que zero.",
        };
      }
      totalAmount = Math.round(parsedTotal * 100) / 100;
      if (carta.amount > totalAmount + 0.001) {
        return {
          ok: false,
          message:
            "Liberação antecipada: o valor usado da carta de crédito não pode superar o valor total da carta.",
        };
      }
    }
    creditLetter = {
      ...(totalAmount !== undefined ? { totalAmount } : {}),
      usedAmount: carta.amount,
      ...(carta.administrator ? { administrator: carta.administrator } : {}),
      ...(carta.expectedDate ? { expectedDate: carta.expectedDate } : {}),
    };
  }

  return {
    ok: true,
    value: {
      releaseDate,
      paidAmount,
      remainingAmount,
      retainCrvUntilSettlement,
      ...(fallbackDays !== undefined ? { fallbackDays } : {}),
      ...(creditLetter ? { creditLetter } : {}),
    },
  };
}

/** Gera os parágrafos da cláusula de condições adicionais para liberação antecipada do veículo no contrato. */
export function buildEarlyReleaseParagraphs(early: EarlyReleaseConditions): string[] {
  const money = (value: number) => formatAdminMoney(value).replace(/\u00a0/g, " ");
  const releaseDateBR = formatIsoCivilDateBR(early.releaseDate) || early.releaseDate;
  const paragraphs: string[] = [
    `Por acordo expresso entre as partes, a VENDEDORA autoriza a liberação e entrega antecipada do veículo ao(à) COMPRADOR(A) em ${releaseDateBR}, antes da quitação integral do preço, tendo sido pago até a presente data o valor de ${money(early.paidAmount)} e permanecendo o saldo restante de ${money(early.remainingAmount)} a quitar.`,
  ];

  if (early.creditLetter) {
    const { usedAmount, totalAmount, administrator, expectedDate } = early.creditLetter;
    const expectedBR = expectedDate ? formatIsoCivilDateBR(expectedDate) : "";
    const parts = [
      `O saldo restante de ${money(usedAmount)} será quitado mediante carta de crédito de consórcio contemplada`,
    ];
    if (administrator) parts.push(`administradora ${administrator}`);
    if (totalAmount && totalAmount > 0) {
      parts.push(
        `no valor total de ${money(totalAmount)}, sendo utilizados ${money(usedAmount)} na quitação deste veículo`,
      );
    }
    if (expectedBR) parts.push(`com liberação prevista para ${expectedBR}`);
    paragraphs.push(`${parts.join(", ")}.`);
  }

  if (early.retainCrvUntilSettlement) {
    paragraphs.push(
      "O Certificado de Registro do Veículo (CRV/ATPV-e) e a documentação de transferência permanecerão retidos em poder da VENDEDORA até a efetiva compensação e quitação integral do saldo devedor, sem prejuízo da responsabilidade integral do(a) COMPRADOR(A) por multas, infrações de trânsito, débitos, guarda, conservação e danos a terceiros a partir da data da entrega antecipada do veículo.",
    );
  }

  if (early.fallbackDays && early.fallbackDays > 0) {
    const unit = early.fallbackDays === 1 ? "dia" : "dias";
    paragraphs.push(
      `Caso o pagamento complementar não seja liberado na data prevista, o(a) COMPRADOR(A) terá o prazo de ${early.fallbackDays} ${unit} para quitar o saldo restante por outra forma de pagamento ajustada com a VENDEDORA ou devolver o veículo nas mesmas condições em que o recebeu.`,
    );
  } else {
    paragraphs.push(
      "Caso o pagamento complementar não seja liberado na data prevista, o(a) COMPRADOR(A) deverá ajustar imediatamente outra forma de quitação do saldo restante com a VENDEDORA ou devolver o veículo nas mesmas condições em que o recebeu.",
    );
  }

  return paragraphs;
}
