import {
  formatChatPrice,
  isChatSelectionQuery,
  parsePriceLimit,
} from "@/lib/chat-prompt";
import {
  WHATSAPP_BRAND,
  WHATSAPP_MESSAGES,
  formatCustomerVehicleWhatsAppText,
  applyWhatsAppUtm,
  whatsappContentFromVehicle,
  whatsappUrl,
  site,
} from "@/lib/site";
import {
  buildWhatsAppCarMessage,
  shortVersion,
  type VehicleWhatsAppIntent,
} from "@/lib/vehicle-display";

export type ChatTextPart =
  | { type: "text"; value: string }
  | { type: "link"; href: string; label: string };

export type ChatWhatsAppCta = {
  href: string;
  label: string;
  benefit: string;
  /** Rótulo do `WhatsAppClick`; só muda onde a intenção precisa ser contada à parte. */
  trackingLabel?: string;
  /** Veículo específico associado ao CTA (para `AddToCart`/`Lead` fora da ficha). */
  vehicle?: ChatWhatsAppVehicle | null;
  /** Múltiplos veículos disponíveis recomendados no handoff do CTA. */
  vehicles?: ChatWhatsAppVehicle[];
};

const URL_RE = /https?:\/\/[^\s]+/g;

export function extractWhatsAppHref(text: string): string | null {
  const match = text.match(/https:\/\/wa\.me\/\d+(?:\?text=[^\s<]+)?/i);
  if (!match) return null;
  const href = match[0];
  if (/[?&]text=/i.test(href)) return href.replace(/[;,!?]+$/, "");
  return href.replace(/[.,;:!?]+$/, "");
}

function fold(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function splitChatLinks(text: string): ChatTextPart[] {
  const markdown = /(?:\*\*)?\[([^\]\n]+)\]\(([^)\n]*)\)(?:\*\*)?/g;
  if (markdown.test(text)) {
    markdown.lastIndex = 0;
    const result: ChatTextPart[] = [];
    let cursor = 0;
    for (const match of text.matchAll(markdown)) {
      result.push(...splitChatLinks(text.slice(cursor, match.index)));
      const href = match[2]!;
      const safe = /^\/estoque\/[a-zA-Z0-9_-]+$/.test(href) || /^https:\/\/wa\.me\/\d+(?:\?[^\s\\]*)?$/.test(href);
      result.push(safe ? { type: "link", href, label: match[1]!.replace(/\*\*/g, "") } : { type: "text", value: match[1]!.replace(/\*\*/g, "") });
      cursor = match.index! + match[0].length;
    }
    result.push(...splitChatLinks(text.slice(cursor)));
    return result;
  }
  text = text.replace(/(?:\*\*)?\[[^\]\n]*(?:\]\([^\)\n]*)?$/, "");
  const parts: ChatTextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push({ type: "text", value: text.slice(last, start) });
    }
    const raw = match[0];
    const href = raw.replace(/[.,;:!?]+$/, "");
    parts.push(/^https:\/\/wa\.me\/\d+(?:\?[^\s]*)?$/.test(href) ? { type: "link", href, label: "WhatsApp" } : { type: "text", value: href });
    last = start + href.length;
  }
  if (last < text.length) {
    parts.push({ type: "text", value: text.slice(last) });
  }
  return parts.length > 0 ? parts : [{ type: "text", value: text }];
}

/** Texto da bolha sem URL seca — o WhatsApp vira botão à parte. */
export function displayChatText(text: string) {
  // "é só chamar lá em <link> que ele te ajuda": o conector sai junto com o link.
  const connector = String.raw`\s+(?:l[aá]\s+)?(?:em|no|pelo|aqui|neste link|nesse link)\s*:?\s*`;
  let value = text
    .replace(new RegExp(String.raw`${connector}https?:\/\/wa\.me\/\S*?[.!]?(?=[ \t]*$)`, "gim"), ".")
    .replace(new RegExp(String.raw`${connector}(?=https?:\/\/wa\.me\/)`, "gi"), " ")
    // "…horário marcado: <link>" no fim da linha: sem o link, o ":" fecha a frase (o botão vem abaixo).
    .replace(/\s*:[ \t]*https?:\/\/wa\.me\/\S*[ \t]*$/gim, ".")
    .replace(URL_RE, "")
    .replace(/[ \t]{2,}/g, " ");
  value = value
    .split("\n")
    .map((line) => {
      const trimmed = line.replace(/[ \t]+$/g, "");
      if (/^(?:chama no |fala com a gente no |chama a gente no )?whatsapp\s*:?\s*$/i.test(
        trimmed.trim(),
      )) {
        return "";
      }
      return trimmed
        .replace(/\bwhatsapp\s*:\s*$/i, "WhatsApp.")
        // Sem a URL, "é só chamar lá em" ficaria pendurado: fecha a frase (o botão vem logo abaixo).
        .replace(/\s+(?:l[aá]\s+)?(?:em|no|pelo|aqui|neste link|nesse link)\s*[:.]?$/i, ".");
    })
    .join("\n");
  value = value.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  value = value.replace(/\s+([.,;:])/g, "$1").trim();
  return value;
}

/**
 * Texto para a região ao vivo do leitor de tela: a resposta já concluída (sem URL seca e sem
 * narrar o streaming nem repetir os cards). Durante o envio só avisa que está consultando.
 */
export function chatLiveAnnouncement(
  messages: Array<{ role: string; content: string }>,
  pending: boolean,
) {
  if (pending) return "Consultando sua pergunta";
  if (messages.length <= 1) return "Assistente aberto";
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant") return "Assistente aberto";
  const text = displayChatText(last.content).replace(/\s+/g, " ").trim();
  if (!text) return "Resposta disponível no chat";
  return text.length > 600 ? `${text.slice(0, 597).trimEnd()}…` : text;
}

export type ChatWhatsAppVehicle = {
  id?: string;
  label: string;
  brand?: string;
  model?: string;
  version?: string | null;
  year?: number;
  price?: number;
  path?: string;
  category?: string;
  sold?: boolean;
  catalog?: boolean;
};

export function chatCardWhatsAppVehicle(vehicle: {
  id?: string;
  href: string;
  title: string;
  brand: string;
  model: string;
  version?: string | null;
  year: number;
  price: number;
  category?: string;
  sold?: boolean;
  catalog?: boolean;
}): ChatWhatsAppVehicle {
  const version = shortVersion(vehicle.version, vehicle.model);
  return {
    ...(vehicle.id ? { id: vehicle.id } : {}),
    label: `${vehicle.title}${version ? ` ${version}` : ""} ${vehicle.year}`.trim(),
    brand: vehicle.brand,
    model: vehicle.model,
    version: vehicle.version,
    year: vehicle.year,
    price: vehicle.sold ? undefined : vehicle.price,
    path: vehicle.href,
    category: vehicle.category,
    ...(vehicle.sold ? { sold: true } : {}),
    ...(typeof vehicle.catalog === "boolean" ? { catalog: vehicle.catalog } : {}),
  };
}

export function resolveChatWhatsAppVehicle(
  pageVehicle?: ChatWhatsAppVehicle | null,
  cards: Array<{
    id?: string;
    href: string;
    title: string;
    brand: string;
    model: string;
    version?: string | null;
    year: number;
    price: number;
    category?: string;
    sold?: boolean;
    catalog?: boolean;
  }> = [],
): ChatWhatsAppVehicle | null {
  if (pageVehicle?.sold) return pageVehicle;
  if (pageVehicle && cards.length <= 1) return pageVehicle;
  if (cards.length === 1) return chatCardWhatsAppVehicle(cards[0]!);
  return pageVehicle ?? null;
}

function chatVehicleWhatsAppText(
  vehicle: ChatWhatsAppVehicle,
  intent: VehicleWhatsAppIntent,
  topic?: string | null,
) {
  const isMoto = vehicle.category === "moto";
  const path = vehicle.path?.startsWith("/estoque/") ? vehicle.path : "";
  if (
    vehicle.price != null &&
    vehicle.price > 0 &&
    vehicle.brand &&
    vehicle.model &&
    vehicle.year &&
    path
  ) {
    return buildWhatsAppCarMessage({
      id: vehicle.id,
      brand: vehicle.brand,
      model: vehicle.model,
      version: vehicle.version,
      yearModel: vehicle.year,
      price: vehicle.price,
      path,
      isMoto,
      intent,
      topic,
      pageOrigin: "chat",
    });
  }
  if (intent === "question" || intent === "photos") {
    return formatCustomerVehicleWhatsAppText({
      intent,
      label: vehicle.label,
      isMoto,
      topic,
    });
  }
  if (intent === "finance") {
    return WHATSAPP_MESSAGES.vehicleFinance(vehicle.label, isMoto);
  }
  if (intent === "trade") {
    return WHATSAPP_MESSAGES.vehicleTrade(vehicle.label, isMoto);
  }
  if (intent === "video") {
    return WHATSAPP_MESSAGES.vehicleVideo(vehicle.label, isMoto);
  }
  return WHATSAPP_MESSAGES.vehicle(vehicle.label, isMoto);
}

function chatWhatsAppTrack(vehicle?: ChatWhatsAppVehicle | null) {
  return {
    campaign: "chat" as const,
    content: whatsappContentFromVehicle({
      id: vehicle?.id,
      path: vehicle?.path,
    }),
    car: vehicle
      ? {
          id: vehicle.id,
          path: vehicle.path,
          brand: vehicle.brand,
          model: vehicle.model || vehicle.label,
        }
      : undefined,
  };
}

export type ChatHandoffVehicle = {
  id?: string;
  brand?: string;
  model?: string;
  version?: string | null;
  year?: number;
  label?: string;
  category?: string;
  href?: string;
  /** Câmbio e preço da unidade: sem eles o recorte da sessão não vai para o WhatsApp. */
  transmission?: string | null;
  price?: number | null;
  sold?: boolean;
  catalog?: boolean;
};

export type ChatHandoffContext = {
  vehicles?: ChatHandoffVehicle[];
  priceLimit?: number | null;
  transmission?: "automatico" | "manual" | null;
};

function handoffVehicleLabel(vehicle: ChatHandoffVehicle) {
  const version = shortVersion(vehicle.version, vehicle.model ?? "");
  const base = [vehicle.brand, vehicle.model].filter(Boolean).join(" ").trim();
  const withVersion =
    version && base && !base.toLowerCase().includes(version.toLowerCase())
      ? `${base} ${version}`
      : base;
  const label = (withVersion || vehicle.label || "").replace(/\s+/g, " ").trim();
  return vehicle.year && !label.includes(String(vehicle.year))
    ? `${label} ${vehicle.year}`
    : label;
}

/** Pré-preenche o WhatsApp só com veículos recebidos e o recorte da sessão. */
export function formatChatHandoffMessage(input: ChatHandoffContext = {}) {
  const labels = (input.vehicles ?? [])
    .map(handoffVehicleLabel)
    .filter(Boolean)
    .slice(0, 3);
  if (labels.length === 0) return WHATSAPP_MESSAGES.help;
  const names =
    labels.length === 1
      ? labels[0]!
      : labels.length === 2
        ? `${labels[0]} e ${labels[1]}`
        : `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
  const moto =
    (input.vehicles ?? []).length > 0 &&
    (input.vehicles ?? [])
      .slice(0, labels.length)
      .every((vehicle) => vehicle.category === "moto");
  const article = moto ? "a" : "o";
  // O recorte da sessão só entra na mensagem se TODOS os carros citados o cumprem;
  // senão o WhatsApp diria "automático até R$ 90.000" de um carro manual.
  const shown = (input.vehicles ?? []).slice(0, labels.length);
  const gearOk = (vehicle: ChatHandoffVehicle) => {
    const value = fold(vehicle.transmission ?? "");
    if (!value || /semi/.test(value)) return false;
    return input.transmission === "automatico"
      ? /automatic|cvt/.test(value)
      : /manual/.test(value) && !/automatic/.test(value);
  };
  const transmission =
    input.transmission && shown.every(gearOk) ? input.transmission : null;
  const priceLimit =
    input.priceLimit != null &&
    input.priceLimit > 0 &&
    shown.every((vehicle) => vehicle.price != null && vehicle.price > 0 && vehicle.price <= input.priceLimit!)
      ? input.priceLimit
      : null;
  const gear =
    transmission === "automatico"
      ? labels.length > 1
        ? "automáticos"
        : "automático"
      : transmission === "manual"
        ? labels.length > 1
          ? "manuais"
          : "manual"
        : "";
  const budget =
    priceLimit != null
      ? `até ${formatChatPrice(priceLimit)}`
      : "";
  const context = [gear, budget].filter(Boolean).join(" ");
  const contextBit = context ? ` ${context}` : "";
  const links = (input.vehicles ?? []).slice(0, 3)
    .flatMap(vehicle => /^\/estoque\/[a-z0-9-]+$/i.test(vehicle.href ?? "")
      ? [`${site.url}${vehicle.href}`]
      : []);
  return [`Oi! Vi ${article} ${names}${contextBit} no site da ${WHATSAPP_BRAND} e quero saber mais.`, ...links].join("\n");
}

/** Orçamento e câmbio ditos pelo visitante. Não lê a resposta do assistente. */
export function chatSessionHints(
  messages: Array<{ role: string; content: string }>,
) {
  let priceLimit: number | null = null;
  let transmission: "automatico" | "manual" | null = null;
  for (const message of messages) {
    if (message.role !== "user") continue;
    const price = parsePriceLimit(message.content);
    if (price != null) priceLimit = price;
    const text = fold(message.content);
    const auto = /\b(automatico|automatica|cvt)\b/.test(text);
    const manual = /\bmanual(?:is)?\b/.test(text);
    if (auto && !manual) transmission = "automatico";
    else if (manual && !auto) transmission = "manual";
  }
  return { priceLimit, transmission };
}

export function chatHeaderWhatsAppMessage(input: {
  cards?: ChatHandoffVehicle[];
  pageMessage?: string | null;
  priceLimit?: number | null;
  transmission?: "automatico" | "manual" | null;
}) {
  const cards = (input.cards ?? []).filter(
    (vehicle) => vehicle.model || vehicle.label || vehicle.brand,
  );
  if (cards.length > 0) {
    return formatChatHandoffMessage({
      vehicles: cards,
      priceLimit: input.priceLimit,
      transmission: input.transmission,
    });
  }
  return input.pageMessage?.trim() || WHATSAPP_MESSAGES.help;
}

export type ChatCtaIntent =
  | "finance"
  | "trade"
  | "visit"
  | "photos"
  | "video"
  | "question"
  | null;

/** Assunto do botão do WhatsApp — sai da pergunta do visitante, não da resposta. */
export function chatCtaIntent(userText: string): ChatCtaIntent {
  const t = fold(userText);
  if (!t.trim()) return null;
  if (/financ|parcel|prestac|simula|\b(?:60|48|36|24|18|12)\s*x\b|\b(?:60|48|36|24|18|12)\s*vezes\b|cartao|\bentrada\b|\bboleto\b/.test(t)) return "finance";
  if (/\btroc(?:a|ar|o)\b|meu (?:usado|carro|veiculo|moto)|avaliar? (?:o )?meu|dar (?:o )?meu|\bna troca\b/.test(t)) return "trade";
  if (/visit|agendar|ver (?:ele |ela |o carro |a moto )?(?:de perto|pessoalmente)|test ?drive|\bir ai\b|passar ai|onde (?:fica|voces ficam)|endereco|retirar|buscar o carro/.test(t)) return "visit";
  if (/\bvideos?\b/.test(t)) return "video";
  if (/\bfotos?\b|\bimage(?:m|ns)\b|\bprints?\b/.test(t)) return "photos";
  return "question";
}

/** Após escolher “o Civic” numa pergunta de mídia, o assunto vem da resposta confirmada. */
export function chatReplyCtaIntent(text: string, userText: string): ChatCtaIntent {
  const intent = chatCtaIntent(userText);
  if (intent === "question" && /^o consultor manda (?:mais fotos|um video) do /.test(fold(text))) {
    return /^o consultor manda um video/.test(fold(text)) ? "video" : "photos";
  }
  return intent;
}

const CTA_TOPICS: Array<[RegExp, string]> = [
  [/\bmotor|\bpotencia|\bcv\b|\bturbo|\bcilindrada|\btorque/, "motor"],
  [/\bcambio|\bmarchas?\b|\bautomatic|\bmanual\b|\bcvt\b/, "câmbio"],
  [/porta[ -]?malas|\bbagag|\blitros\b/, "porta-malas"],
  [/\bconsumo|\beconomi|km ?\/ ?l|\bgasta\b|\bautonomia/, "consumo"],
  [/\bquilometr|\bkm\b|\brodad/, "quilometragem"],
  [/\bairbags?|\babs\b|\bseguranca|\bestabilidade/, "segurança"],
  [/\bopcion|\bmultimidia|\bcamera|\bsensor|\bteto|\bcentral|\bacessorio|\bcompleto|\bitens\b/, "opcionais"],
  [/\bgarantia/, "garantia"],
  [/\bdocument|\btransfer|\bipva|\blicenciamento/, "documentação"],
  [/\bcor\b|\bpintura/, "cor"],
];

/** “motor, câmbio e porta-malas” — até 3 assuntos citados na pergunta. */
export function chatCtaTopic(userText: string): string {
  const t = fold(userText);
  const topics = CTA_TOPICS.filter(([re]) => re.test(t)).map(([, name]) => name).slice(0, 3);
  if (topics.length <= 1) return topics[0] ?? "";
  return `${topics.slice(0, -1).join(", ")} e ${topics[topics.length - 1]}`;
}

export function chatWhatsAppCta(
  text: string,
  vehicle?: ChatWhatsAppVehicle | null,
  opts: {
    force?: boolean;
    handoff?: ChatHandoffContext;
    /** Última pergunta do visitante: define o assunto do botão. */
    userText?: string | null;
    /** Carro do card anterior (follow-up sem card: “aceita troca nele?”). Só pra parcela, troca, visita e fotos. */
    contextVehicle?: ChatWhatsAppVehicle | null;
  } = {},
): ChatWhatsAppCta | null {
  if (!opts.force && !/whatsapp|wa\.me/i.test(text)) return null;
  const folded = fold(text);
  const hasUser = typeof opts.userText === "string" && opts.userText.trim() !== "";
  const userIntent = hasUser ? chatReplyCtaIntent(text, opts.userText ?? "") : null;
  // Sem a pergunta (chamadas antigas), cai no texto da resposta.
  const wants = (intent: "finance" | "trade", replyRe: RegExp) =>
    hasUser ? userIntent === intent : replyRe.test(folded);
  const subject = vehicle ?? (userIntent && userIntent !== "question" ? opts.contextVehicle ?? null : null);
  const subjectTrack = chatWhatsAppTrack(subject);
  const track = chatWhatsAppTrack(vehicle);
  const fromReply = extractWhatsAppHref(text);
  const waitlistHref =
    fromReply && /[?&]text=/.test(fromReply)
      ? applyWhatsAppUtm(fromReply, track)
      : whatsappUrl(WHATSAPP_MESSAGES.wanted(), track);

  if (vehicle?.sold) {
    return {
      href: whatsappUrl(WHATSAPP_MESSAGES.wanted(vehicle.label), track),
      label: "Avisar quando chegar",
      benefit: "Consultor procura o modelo pra você",
      vehicle: null,
    };
  }

  if (/assuntos da garagem|outros temas/.test(folded)) {
    return {
      href: whatsappUrl(WHATSAPP_MESSAGES.help, track),
      label: "Falar com a loja",
      benefit: "Consultor humano · das 8h às 23h",
      vehicle: null,
    };
  }
  // Cards abaixo são alternativas disponíveis; o aviso continua sobre o modelo vendido.
  if (/ja foi vendido/.test(folded)) {
    return {
      href: waitlistHref,
      label: "Avisar quando chegar",
      benefit: "Consultor procura o modelo pra você",
      vehicle: null,
    };
  }
  const isWaitlistReply =
    /nao esta na lista|nao esta no estoque agora|nao temos\b.{0,80}\bno estoque agora|nao tem anuncio|nessa combinacao|quando chegar|se preferir outro cambio.{0,60}consultar novidades|se quiser consultar novidades ou encomenda|se quiser ver opcoes parecidas|se quiser ver alternativas parecidas|nao tenho automatico nem manual nesse recorte/.test(
      folded,
    );
  const handoffVehicles = opts.handoff?.vehicles?.filter(
    (item) => item.model || item.label || item.brand,
  );
  const handoffReady =
    (handoffVehicles?.length ?? 0) > 0 &&
    (opts.handoff?.priceLimit != null ||
      opts.handoff?.transmission != null ||
      (handoffVehicles?.length ?? 0) > 1);
  const handoffLeadVehicles: ChatWhatsAppVehicle[] =
    !isWaitlistReply && (handoffVehicles?.length ?? 0) > 0
      ? (handoffVehicles ?? [])
          .filter((item) => Boolean(item.id) && !item.sold)
          .map((item) => ({
            id: item.id,
            label: handoffVehicleLabel(item) || item.model || item.brand || "Veículo",
            brand: item.brand,
            model: item.model,
            version: item.version,
            year: item.year,
            price: item.price != null && item.price > 0 ? item.price : undefined,
            path: item.href,
            category: item.category,
            ...(typeof item.catalog === "boolean" ? { catalog: item.catalog } : {}),
          }))
      : [];
  const multiSubjectVehicles =
    !subject && handoffLeadVehicles.length > 0
      ? { vehicles: handoffLeadVehicles }
      : {};
  if (wants("finance", /financi|parcela|60x|simul|cartao|18 vez/)) {
    return {
      href: whatsappUrl(
        subject
          ? chatVehicleWhatsAppText(subject, "finance")
          : WHATSAPP_MESSAGES.finance,
        subjectTrack,
      ),
      label: "Falar sobre financiamento",
      benefit: "O consultor explica as condições no seu caso",
      vehicle: subject,
      ...multiSubjectVehicles,
    };
  }
  if (wants("trade", /\btroca\b/)) {
    return {
      href: whatsappUrl(
        subject
          ? chatVehicleWhatsAppText(subject, "trade")
          : WHATSAPP_MESSAGES.sell,
        subjectTrack,
      ),
      label: "Avaliar minha troca",
      benefit: "Valor da troca com fotos, pelo WhatsApp",
      vehicle: subject,
      ...multiSubjectVehicles,
    };
  }
  if (userIntent === "visit") {
    return {
      href: whatsappUrl(
        subject
          ? chatVehicleWhatsAppText(subject, "visit")
          : WHATSAPP_MESSAGES.visit,
        subjectTrack,
      ),
      label: "Agendar visita",
      benefit: "Consultor combina dia e local",
      vehicle: subject,
      ...multiSubjectVehicles,
    };
  }
  if (userIntent === "photos" || userIntent === "video") {
    return {
      href: whatsappUrl(
        subject
          ? chatVehicleWhatsAppText(subject, userIntent)
          : formatCustomerVehicleWhatsAppText({ intent: "photos" }),
        subjectTrack,
      ),
      label: userIntent === "video" ? "Pedir vídeo" : "Pedir mais fotos",
      benefit: "O consultor manda pelo WhatsApp",
      ...(userIntent === "video" ? { trackingLabel: "chat-video" } : {}),
      vehicle: subject,
      ...multiSubjectVehicles,
    };
  }
  if (isWaitlistReply) {
    return {
      href: waitlistHref,
      label: "Avisar quando chegar",
      benefit: "Consultor procura o modelo pra você",
      vehicle: null,
    };
  }
  if (userIntent === "question" && vehicle) {
    const name = (vehicle.model || vehicle.label || "").trim();
    return {
      href: whatsappUrl(
        chatVehicleWhatsAppText(vehicle, "question", chatCtaTopic(opts.userText ?? "")),
        track,
      ),
      label: name
        ? `Perguntar sobre ${vehicle.category === "moto" ? "a" : "o"} ${name}`
        : "Tirar dúvidas",
      benefit: "Tirar dúvidas com o consultor",
      vehicle,
    };
  }
  return {
    href: whatsappUrl(
      handoffReady
        ? formatChatHandoffMessage({
            vehicles: handoffVehicles,
            priceLimit: opts.handoff?.priceLimit,
            transmission: opts.handoff?.transmission,
          })
        : vehicle
          ? chatVehicleWhatsAppText(vehicle, "interest")
          : WHATSAPP_MESSAGES.help,
      track,
    ),
    label: "Chamar consultor",
    benefit: "Confirma o modelo · das 8h às 23h",
    vehicle: vehicle ?? null,
    ...(handoffReady && !vehicle && handoffLeadVehicles.length > 0
      ? { vehicles: handoffLeadVehicles }
      : {}),
  };
}

/** “esse / dele” — aponta pro card único da tela, não pra um modelo nomeado. */
export function isAnaphoricVehicleFollowUp(mensagem: string): boolean {
  const folded = fold(mensagem);
  return /\b(esse|essa|esses|essas|este|esta|estes|estas|isso|isto|ele|ela|dele|dela|deles|delas|desse|dessa|desses|dessas|deste|desta|destes|destas|nele|nela|entre os dois|entre as duas|entre os tres|entre as tres)\b/.test(
    folded,
  );
}

export type ChatShownVehicle = {
  id: string;
  brand?: string;
  model?: string;
};

export function lastSingleChatVehicleId(
  messages: Array<{ role: string; vehicles?: ChatShownVehicle[] }>,
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role !== "assistant") continue;
    const vehicles = msg.vehicles ?? [];
    if (vehicles.length === 1) return vehicles[0]?.id;
    if (vehicles.length > 1) return undefined;
  }
  return undefined;
}

/** Últimos mini-anúncios da conversa — inclusive lista de 2–3 cards. */
export function lastShownChatVehicles(
  messages: Array<{ role: string; vehicles?: ChatShownVehicle[] }>,
): ChatShownVehicle[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role !== "assistant") continue;
    const vehicles = msg.vehicles ?? [];
    if (vehicles.length > 0) return vehicles;
  }
  return [];
}

/** Casa “do fox” com um card já mostrado. Não pega marca solta (volkswagen). */
export function namedShownChatVehicleId(
  mensagem: string,
  shown: ChatShownVehicle[],
): string | undefined {
  if (shown.length === 0) return undefined;
  const folded = fold(mensagem);
  const hits = shown.filter((vehicle) => {
    const model = fold(vehicle.model ?? "");
    return model.length >= 3 && folded.includes(model);
  });
  if (hits.length === 0) return undefined;
  const uniqueIds = [...new Set(hits.map((vehicle) => vehicle.id))];
  if (uniqueIds.length === 1) return uniqueIds[0];
  const uniqueModels = [
    ...new Set(hits.map((vehicle) => fold(vehicle.model ?? ""))),
  ];
  if (uniqueModels.length === 1) return hits[0]?.id;
  return undefined;
}

/** Chips de refinamento após exibir cards. Só oferece "Só automáticos" com confirmação no estoque. */
export function chatRefinementFollowups(
  userText: string,
  vehicles: Array<{ transmission?: string | null }>,
  hasAutomaticInStock?: boolean,
): string[] {
  if (vehicles.length === 0) return [];
  const lower = fold(userText);
  const suggestions: string[] = [];
  const allAuto = vehicles.every((v) => /autom|cvt/i.test(v.transmission ?? ""));
  if (hasAutomaticInStock === true && !allAuto && !/automatic/.test(lower)) {
    suggestions.push("Só automáticos");
  }
  if (!/barat|menor preco|em conta/.test(lower)) suggestions.push("Mais barato");
  if (!/menor km|menos rodad|km/.test(lower)) suggestions.push("Menor km");
  if (suggestions.length < 3 && !/financ/.test(lower)) {
    suggestions.push("Financiamento em até 60x");
  }
  return suggestions.slice(0, 3);
}

const GENERIC_CLOSING_QUESTION_RE =
  /(?:^|\n+)(?:Qual (?:deles|delas|desses|dessas(?: motos)?|detalhe dess[ea](?: moto| carro)?) você quer conhecer(?: melhor)?\?|Quer conhecer(?: melhor)? ess[ea](?: moto| carro)?\?)$/i;

/** Troca a pergunta genérica de fechamento quando há chips, preservando o texto anterior (ex.: aviso de consumo). */
export function formatChatClosingText(
  closingText: string,
  hasRefinementChips: boolean,
): string {
  if (!hasRefinementChips) return closingText;
  const trimmed = closingText.trim();
  if (!GENERIC_CLOSING_QUESTION_RE.test(trimmed)) return closingText;
  return trimmed.replace(GENERIC_CLOSING_QUESTION_RE, (match) =>
    match.startsWith("\n") ? "\n\nQuer refinar a busca?" : "Quer refinar a busca?",
  );
}

export function resolveChatRequestVehicleId(opts: {
  mensagem: string;
  pageVehicleId?: string;
  lastSingleCardId?: string;
  shownCards?: ChatShownVehicle[];
}): string | undefined {
  const named = namedShownChatVehicleId(opts.mensagem, opts.shownCards ?? []);
  // A ficha aberta supplies context for facts, not a restriction on a new search.
  if (
    isChatSelectionQuery(opts.mensagem) &&
    !isAnaphoricVehicleFollowUp(opts.mensagem)
  ) {
    return named;
  }
  if (opts.pageVehicleId) {
    if (named && named !== opts.pageVehicleId) return named;
    return opts.pageVehicleId;
  }
  if (named) return named;
  if (!opts.lastSingleCardId) return undefined;
  if (!isAnaphoricVehicleFollowUp(opts.mensagem) && !["photos", "video"].includes(chatCtaIntent(opts.mensagem) ?? "")) return undefined;
  return opts.lastSingleCardId;
}
