import { isLeadOrigin } from "./lead-origin";
/** Pedido de quem não achou o modelo no estoque ou na ficha. Mesma tabela dos outros leads. */
export const WANTED_LEAD_SOURCE = "nao-encontrou";
/** Conversa inbound recebida no WhatsApp da loja e registrada automaticamente pelo Claw. */
export const WHATSAPP_CLAW_SOURCE = "whatsapp-claw";

/** Origens de compra iniciadas pelo WhatsApp (clique no site ou conversa direta no número da loja). */
export function isPurchaseWhatsAppSource(source?: string | null): source is string {
  return Boolean(
    source && (source === WHATSAPP_CLAW_SOURCE || source.startsWith("whatsapp:")),
  );
}

/** Origens do funil de compra (não inclui `vender`, que é avaliação de usado do cliente). */
export function isPurchaseFunnelSource(source?: string | null): source is string {
  return Boolean(
    source &&
      (source === "chatbot-site" ||
        source === WANTED_LEAD_SOURCE ||
        isPurchaseWhatsAppSource(source)),
  );
}

export const LEAD_STATUSES = [
  "novo",
  "contatado",
  "conversa",
  "visita-marcada",
  "visitou",
  "avaliado",
  "negociando",
  "fechado",
  "perdido",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  novo: "Novo",
  contatado: "Contatado",
  conversa: "Conversa",
  "visita-marcada": "Visita marcada",
  visitou: "Visitou",
  avaliado: "Avaliado",
  negociando: "Negociando",
  fechado: "Fechado",
  perdido: "Perdido",
};

export const LEAD_STATUS_STYLE: Record<LeadStatus, string> = {
  novo: "bg-brand/15 text-brand-light",
  conversa: "bg-brand/15 text-brand-light",
  "visita-marcada": "bg-brand-orange/15 text-brand-orange",
  visitou: "bg-brand-yellow/15 text-brand-yellow",
  contatado: "bg-brand-orange/15 text-brand-orange",
  avaliado: "bg-brand-yellow/15 text-brand-yellow",
  negociando: "bg-white/10 text-cream",
  fechado: "bg-emerald-500/15 text-emerald-400",
  perdido: "bg-white/5 text-muted",
};

export function isLeadStatus(value: string): value is LeadStatus {
  return (LEAD_STATUSES as readonly string[]).includes(value);
}

export function leadFirstName(name: string) {
  return name.trim().split(/\s+/)[0] || "cliente";
}

export function whatsappUrl(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(text)}`;
}

export function buildLeadWhatsAppUrl(lead: {
  phone: string;
  name: string;
  vehicleInfo?: string | null;
  plate?: string | null;
  source?: string | null;
}): string {
  const firstName = leadFirstName(lead.name);
  let text = "";
  if (lead.source === "chatbot-site") {
    const topic = lead.vehicleInfo ? ` sobre o ${lead.vehicleInfo}` : "";
    text = `Olá, ${firstName}! Aqui é da Garagem. Você conversou com nosso assistente virtual no site${topic}. Como posso te ajudar?`;
  } else if (lead.source === WANTED_LEAD_SOURCE) {
    const model = lead.vehicleInfo?.trim();
    const about = model ? ` quando chegar um ${model}` : "";
    text = `Olá, ${firstName}! Aqui é da Garagem. Você pediu para ser avisado${about}. Posso te ajudar?`;
  } else if (isPurchaseWhatsAppSource(lead.source)) {
    text = `Olá, ${firstName}! Aqui é da Garagem. Vamos continuar nossa conversa${lead.vehicleInfo ? ` sobre o ${lead.vehicleInfo}` : ""}?`;
  } else {
    const plateClean = (lead.plate ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const plateLabel = plateClean ? ` (placa ${plateClean})` : "";
    const vehicle = lead.vehicleInfo ? ` do ${lead.vehicleInfo}` : "";
    text = `Olá, ${firstName}! Aqui é da Garagem. Recebemos sua solicitação de avaliação${vehicle}${plateLabel}.`;
  }
  return whatsappUrl(lead.phone, text);
}

/** Conversa registrada só com telefone (ou só com nome) ainda aparece com rótulo legível. */
export function leadDisplayName(lead: { name: string; phone?: string | null }) {
  return lead.name.trim() || "Sem nome";
}
export function leadHasPhone(lead: { phone: string }) {
  return lead.phone.replace(/\D/g, "").length >= 10;
}

export function isLeadSource(value: string) {
  return ["vender", "chatbot-site", WANTED_LEAD_SOURCE, WHATSAPP_CLAW_SOURCE].includes(value) ||
    (value.startsWith("whatsapp:") && isLeadOrigin(value.slice("whatsapp:".length)));
}

export const LEAD_LOSS_REASONS = [
  "preco",
  "financiamento",
  "avaliacao-troca",
  "documentacao",
  "comprou-outro",
  "desistiu",
  "sem-resposta",
  "outro",
] as const;

export type LeadLossReason = (typeof LEAD_LOSS_REASONS)[number];

export const LEAD_LOSS_REASON_LABEL: Record<LeadLossReason, string> = {
  preco: "Preço acima do orçamento",
  financiamento: "Financiamento não aprovado / taxa",
  "avaliacao-troca": "Valor do usado na troca",
  documentacao: "Documentação / restrição",
  "comprou-outro": "Comprou outro veículo",
  desistiu: "Adiou ou desistiu da compra",
  "sem-resposta": "Parou de responder",
  outro: "Outro motivo",
};

export function isLeadLossReason(value: string): value is LeadLossReason {
  return (LEAD_LOSS_REASONS as readonly string[]).includes(value);
}

export function lossReasonActivity(reason: LeadLossReason, detail?: string | null) {
  const cleanDetail = (detail ?? "").trim();
  const label = LEAD_LOSS_REASON_LABEL[reason];
  return `[perda:${reason}] Motivo da perda / objeção: ${label}${cleanDetail ? ` — ${cleanDetail}` : ""}`;
}

export function extractLossReasonFromNote(note: string): LeadLossReason | null {
  const match = /^\[perda:([^\]]+)\]/.exec(note.trim());
  if (!match) return null;
  return isLeadLossReason(match[1]) ? match[1] : null;
}

export type LeadLossSummaryItem = {
  reason: LeadLossReason;
  label: string;
  count: number;
};

export function summarizeLeadLosses(
  leads: Array<{ status: string; lostReason?: string | null }>,
): LeadLossSummaryItem[] {
  const counts = new Map<LeadLossReason, number>();
  for (const lead of leads) {
    if (lead.status !== "perdido" && !lead.lostReason) continue;
    const reason = lead.lostReason && isLeadLossReason(lead.lostReason) ? lead.lostReason : null;
    if (!reason) continue;
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return LEAD_LOSS_REASONS.map((reason) => ({
    reason,
    label: LEAD_LOSS_REASON_LABEL[reason],
    count: counts.get(reason) ?? 0,
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

