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
  noteIds?: string[];
  notes?: ContractPromissoryNote[];
};

const ISO_CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

export function summarizeContractPayments(items: ContractPaymentItem[]): string {
  const parts = items.filter((item) => item.amount > 0).map((item) => {
    const val = formatAdminMoney(item.amount);
    switch (item.method) {
      case "pix":
        return `À vista/PIX (${val})`;
      case "financiamento": {
        const extra = [
          item.bank || "",
          item.installments ? `${item.installments}x${item.installmentAmount ? ` de ${formatAdminMoney(item.installmentAmount)}` : ""}` : "",
          item.downPayment && item.downPayment > 0 ? `entrada ${formatAdminMoney(item.downPayment)}` : "",
        ].filter(Boolean).join(" ");
        return `Financiamento${extra ? ` ${extra}` : ""} (${val})`;
      }
      case "troca": {
        const extra = [item.tradeVehicle || "", item.tradePlate || ""].filter(Boolean).join(" ");
        return `Troca${extra ? ` ${extra}` : ""} (${val})`;
      }
      case "cartao":
        return `Cartão${item.installments ? ` ${item.installments}x` : ""} (${val})`;
      case "sinal":
        return `Sinal (${val})`;
      case "promissoria":
        return `Promissória (${val})`;
      case "carta_credito":
        return `Carta de crédito (${val})`;
    }
  });
  return (parts.join(" + ") || "À vista/PIX").slice(0, 200);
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
    if (typeof obj.bank === "string" && obj.bank.trim()) item.bank = obj.bank.trim().slice(0, 120);
    if (typeof obj.downPayment === "number" && Number.isFinite(obj.downPayment) && obj.downPayment > 0) {
      item.downPayment = Math.round(obj.downPayment * 100) / 100;
    }
    if (typeof obj.installments === "number" && Number.isInteger(obj.installments) && obj.installments > 0 && obj.installments <= 120) {
      item.installments = obj.installments;
    }
    if (typeof obj.installmentAmount === "number" && Number.isFinite(obj.installmentAmount) && obj.installmentAmount > 0) {
      item.installmentAmount = Math.round(obj.installmentAmount * 100) / 100;
    }
    if (typeof obj.tradeVehicle === "string" && obj.tradeVehicle.trim()) item.tradeVehicle = obj.tradeVehicle.trim().slice(0, 120);
    if (typeof obj.tradePlate === "string" && obj.tradePlate.trim()) item.tradePlate = obj.tradePlate.trim().slice(0, 16);
    if (typeof obj.signalDate === "string" && obj.signalDate.trim()) item.signalDate = obj.signalDate.trim().slice(0, 32);
    if (method === "carta_credito") {
      if (typeof obj.administrator === "string" && obj.administrator.trim()) {
        item.administrator = obj.administrator.trim().slice(0, 120);
      }
      if (typeof obj.expectedDate === "string") {
        const candidate = obj.expectedDate.trim();
        if (isValidIsoCivilDate(candidate)) item.expectedDate = candidate;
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
