"use client";

import Link from "next/link";
import { ChatBubbleBody } from "./ChatBubbleBody";
import { publicVehiclePhotoSrc } from "@/lib/public-photo-url";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChatVisitPanel } from "@/components/site/ChatVisitPanel";
import { SiteSupportFloat } from "@/components/site/SiteSupportFloat";
import { trackEvent } from "@/lib/track-event";
import { VehicleCardWhatsApp } from "@/components/site/VehicleCardWhatsApp";
import {
  IconArrowRight,
  IconFileText,
  IconGearShift,
  IconPlay,
  IconShieldCheck,
  IconSwap,
  IconClose,
  IconRefresh,
  IconSend,
  IconWhatsApp,
} from "@/components/site/icons";
import {
  chatStockExploreLabel,
  chatVehicleLabel,
  chatVehiclePrice,
  polishChatReplyWithCards,
  type ChatVehicleCard,
} from "@/lib/chat-cards";
import {
  CHAT_HELP_LABEL,
  consumeSiteChatOpenRequest,
  SITE_CHAT_OPEN_EVENT,
  type SiteChatOpenRequest,
} from "@/lib/chat-open";
import {
  emptyHistory,
  chatSearchContext,
  withoutFailedAttempt,
  readHistoryStore,
  writeHistoryStore,
  saveHistoryForKey,
  readVehicleCards,
  type ChatHistoryStore,
  type ChatMessage,
} from "@/lib/chat-history";
import { chatPageKey } from "@/lib/chat-page";
import { suggestionIconKind } from "@/lib/chat-suggestion-icon";
import {
  chatKeyboardShellStyle,
  chatMobileKeyboardCovered,
} from "@/lib/chat-mobile-viewport";
import { CHAT_FALLBACK_REPLY } from "@/lib/chat-prompt";
import {
  CHAT_NETWORK_FAILURE,
  CHAT_OFFLINE_FAILURE,
  CHAT_ONLINE_AGAIN,
  CHAT_TIMEOUT_FAILURE,
  chatFailureMessage,
  requestChatReply,
} from "@/lib/chat-client-request";
import { readChatResearch } from "@/lib/chat-research-data";
import {
  chatHeaderWhatsAppMessage,
  chatLiveAnnouncement,
  chatSessionHints,
  chatWhatsAppCta,
  chatReplyCtaIntent,
  displayChatText,
  formatChatHandoffMessage,
  lastShownChatVehicles,
  lastSingleChatVehicleId,
  resolveChatRequestVehicleId,
  resolveChatWhatsAppVehicle,
  type ChatHandoffContext,
} from "@/lib/chat-text";
import { buildWhatsAppCarMessage } from "@/lib/whatsapp-car-message";
import { pageWhatsAppMessage } from "@/lib/whatsapp-cta";
import { whatsappPreconnectHandlers } from "@/lib/whatsapp-preconnect";
import {
  classifyChatIntent,
  trackChatEvent,
  trackLead,
  trackWhatsAppClick,
} from "@/lib/meta-pixel";
import {
  whatsappContentFromVehicle,
  whatsappUrl,
} from "@/lib/site";
import {
  chatVehicleCatalogFlag,
  getChatVehicleContext,
  subscribeChatVehicleContext,
  type ChatVehicleContext,
} from "@/lib/chat-vehicle-context";
import { handleFocusTrap } from "@/lib/focus-trap";
import {
  VehicleLeadHit,
  trackVehiclesWhatsAppLead,
  type CatalogVehicleCandidate,
} from "@/lib/funnel-events";
import type { ChatWhatsAppVehicle } from "@/lib/chat-text";


const ASSISTANT_NAME = "Garagem";
const VEHICLE_PLACEHOLDER = "/branding/placeholder-car.png";

const OPENING: ChatMessage = {
  role: "assistant",
  content:
    "Me conta o modelo, o câmbio ou quanto você quer investir. Eu comparo as opções do estoque com você.",
};

const SUGGESTIONS = [
  "Carros até 70 mil?",
  "Automático até 80 mil?",
  "Como funciona o financiamento?",
  "Aceita troca?",
];

const VEHICLE_SUGGESTIONS = [
  "Garantia e condições",
  "Pedir vídeo no WhatsApp",
  "Aceita meu usado na troca?",
  "Falar com um consultor",
];

function SuggestionIcon({ text, index }: { text: string; index: number }) {
  const kind = suggestionIconKind(text);
  if (kind === "gear") return <IconGearShift className="h-4 w-4" />;
  if (kind === "finance") return <IconFileText className="h-4 w-4" />;
  if (kind === "price") {
    return <span className="font-display text-[15px] font-semibold">R$</span>;
  }
  if (kind === "video") return <IconPlay className="h-4 w-4" />;
  if (kind === "trade") return <IconSwap className="h-4 w-4" />;
  if (kind === "warranty") return <IconShieldCheck className="h-4 w-4" />;
  if (kind === "whatsapp") return <IconWhatsApp className="h-4 w-4" />;
  return index === 0 ? (
    <span className="font-display text-[15px] font-semibold">R$</span>
  ) : (
    <IconRefresh className="h-4 w-4" />
  );
}

const CHAT_STORAGE_OPEN_KEY = "garagem_site_chat_is_open_v1";

function historyForKey(store: ChatHistoryStore, key: string): ChatMessage[] {
  const saved = store.byKey[key];
  return Array.isArray(saved) && saved.length > 0 ? saved : [OPENING];
}

function resolveSuggestionPrompt(
  suggestion: string,
  vehicle?: ChatVehicleContext | null,
): string {
  if (!vehicle) return suggestion;
  const isMoto = vehicle.category === "moto";
  const articleO = isMoto ? "a" : "o";
  const prepDa = isMoto ? "da" : "do";
  const prepPela = isMoto ? "pela" : "pelo";
  const vehicleName = `${vehicle.label}${vehicle.year ? ` ${vehicle.year}` : ""}`;
  const lower = suggestion.toLowerCase();

  if (vehicle.sold) {
    if (lower.includes("avisar") || lower.includes("chegar")) {
      return `Vi que ${articleO} ${vehicleName} já foi vendid${articleO}. Podem me avisar quando chegar outro similar no estoque?`;
    }
    if (
      lower.includes("semelhante") ||
      lower.includes("opções") ||
      lower.includes("opcoes")
    ) {
      return `Vi que ${articleO} ${vehicleName} já foi vendid${articleO}. Vocês têm outras opções parecidas no estoque agora?`;
    }
    if (lower.includes("encomend") || lower.includes("modelo")) {
      return `Gostei muito d${prepDa} ${vehicleName}. Vocês conseguem encomendar ou achar um similar pra mim?`;
    }
    if (lower.includes("vendedor") || lower.includes("consultor")) {
      return `Quero falar com um consultor sobre opções parecidas com ${articleO} ${vehicleName}.`;
    }
  }

  if (lower.includes("financiamento")) {
    return `Como funciona o financiamento para ${articleO} ${vehicleName}?`;
  }
  if (lower.includes("vídeo") || lower.includes("video")) {
    return `Como faço para pedir um vídeo ${prepDa} ${vehicleName} pelo WhatsApp?`;
  }
  if (lower.includes("troca") || lower.includes("usado")) {
    return `Vocês aceitam meu veículo usado na troca ${prepPela} ${vehicleName}?`;
  }
  if (
    lower.includes("garantia") ||
    lower.includes("condições") ||
    lower.includes("condicoes")
  ) {
    return `Qual é a garantia e as condições ${prepDa} ${vehicleName}?`;
  }
  if (lower.includes("vendedor") || lower.includes("consultor")) {
    return `Quero falar com um consultor sobre ${articleO} ${vehicleName}.`;
  }
  return suggestion;
}

function ChatLogo() {
  return (
    <span className="relative shrink-0 max-[374px]:hidden" aria-hidden="true">
      <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-b from-[#F0282C] to-[#C8121A] font-display text-[17px] font-bold italic leading-none text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_6px_16px_-6px_rgba(232,24,28,0.7)]">
        G
      </span>
      <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-asphalt bg-brand" />
    </span>
  );
}

function chatFunnelRef(
  override?: ChatWhatsAppVehicle | ChatVehicleContext | null,
) {
  const vehicle = override !== undefined ? override : getChatVehicleContext();
  if (!vehicle?.id) return undefined;
  return {
    vehicleId: vehicle.id,
    slug: whatsappContentFromVehicle({
      id: vehicle.id,
      path: vehicle.path,
    }),
  };
}

function ChatVehicleLeadWrapper({
  vehicle,
  vehicles,
  children,
}: {
  vehicle?: ChatWhatsAppVehicle | ChatVehicleContext | null;
  vehicles?: readonly CatalogVehicleCandidate[];
  children: ReactNode;
}) {
  if (vehicle?.id && !vehicle.sold) {
    const catalog = "catalog" in vehicle ? vehicle.catalog : undefined;
    return (
      <VehicleLeadHit
        contentId={vehicle.id}
        contentName={vehicle.label}
        slug={whatsappContentFromVehicle({ id: vehicle.id, path: vehicle.path })}
        value={vehicle.price}
        make={vehicle.brand}
        model={vehicle.model}
        year={vehicle.year}
        catalog={catalog}
      >
        {children}
      </VehicleLeadHit>
    );
  }
  const available = vehicles?.filter((item) => Boolean(item.id) && !item.sold);
  if (available && available.length > 0) {
    return (
      <span
        className="contents"
        onClickCapture={() => {
          trackVehiclesWhatsAppLead(available, "Assistente");
        }}
      >
        {children}
      </span>
    );
  }
  return <>{children}</>;
}

function ChatWhatsAppButton({
  href,
  label,
  benefit,
  trackingLabel = "chat",
  vehicle: resolvedVehicle,
  vehicles,
}: {
  href: string;
  label: string;
  benefit: string;
  trackingLabel?: string;
  vehicle?: ChatWhatsAppVehicle | ChatVehicleContext | null;
  vehicles?: readonly CatalogVehicleCandidate[];
}) {
  const vehicle =
    resolvedVehicle !== undefined ? resolvedVehicle : getChatVehicleContext();
  return (
    <ChatVehicleLeadWrapper vehicle={vehicle} vehicles={vehicles}>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        {...whatsappPreconnectHandlers(href)}
        onClick={() => trackWhatsAppClick(trackingLabel, chatFunnelRef(vehicle))}
        className="group flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-brand py-2 pl-2.5 pr-4 text-left text-white shadow-[0_10px_24px_-12px_rgba(232,24,28,0.85)] transition hover:bg-[#F0282C] active:bg-[#C8121A] touch-manipulation"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/15">
          <IconWhatsApp className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[13.5px] font-semibold leading-5">
            {label}
          </span>
          <span className="block font-body text-[11.5px] leading-4 text-white/85">
            {benefit}
          </span>
        </span>
        <IconArrowRight className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5" />
      </a>
    </ChatVehicleLeadWrapper>
  );
}

const QUICK_ACTION_CLASS = "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.035] px-3 font-display text-[12px] font-medium leading-none text-cream/85 transition hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-cream active:bg-white/[0.12] touch-manipulation";

function ChatVehicleMini({
  vehicle,
  onVehicleClick,
  handoff,
}: {
  vehicle: ChatVehicleCard;
  onVehicleClick?: (vehicle: ChatVehicleCard) => void;
  handoff?: ChatHandoffContext;
}) {
  const photo = vehicle.photo || VEHICLE_PLACEHOLDER;
  const label = chatVehicleLabel(vehicle);

  const sessionContext =
    handoff?.priceLimit != null || handoff?.transmission != null;
  const whatsappMessage = sessionContext
    ? formatChatHandoffMessage({
        vehicles: [
          {
            brand: vehicle.brand,
            model: vehicle.model,
            version: vehicle.version,
            year: vehicle.year,
            label,
            category: vehicle.category,
            href: vehicle.href,
            transmission: vehicle.transmission,
            price: vehicle.sold ? null : vehicle.price,
          },
        ],
        priceLimit: handoff?.priceLimit,
        transmission: handoff?.transmission,
      })
    : buildWhatsAppCarMessage({
        id: vehicle.id,
        brand: vehicle.brand,
        model: vehicle.model,
        version: vehicle.version,
        yearModel: vehicle.year,
        price: vehicle.sold ? undefined : vehicle.price,
        status: vehicle.sold ? "vendido" : undefined,
        path: vehicle.href,
        isMoto: vehicle.category === "moto",
        pageOrigin: "chat",
      });

  return (
    <article data-chat-vehicle={vehicle.id} className="group relative flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.035] p-2.5 transition hover:border-white/[0.18] hover:bg-white/[0.06]">
      <Link href={vehicle.href} prefetch={false} onClick={() => onVehicleClick?.(vehicle)} aria-label={`${label} — ${chatVehiclePrice(vehicle)}. Abrir ficha`} className="absolute inset-0 rounded-2xl touch-manipulation" />
      <span className="pointer-events-none relative aspect-[4/3] w-[84px] shrink-0 overflow-hidden rounded-xl bg-asphalt ring-1 ring-inset ring-white/[0.08] max-[359px]:w-[72px]">
        {/* eslint-disable-next-line @next/next/no-img-element -- capa remota, sem cota /_next/image */}
        <img src={publicVehiclePhotoSrc(photo)} alt="" width={168} height={126} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" onError={(event) => {
          const image = event.currentTarget;
          if (image.dataset.fallbackUsed === "1") return;
          image.dataset.fallbackUsed = "1"; image.src = VEHICLE_PLACEHOLDER;
        }} />
      </span>
      <div className="pointer-events-none min-w-0 flex-1">
        <h3 className="truncate font-display text-[14px] font-semibold leading-5 text-cream">{vehicle.title}</h3>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[12px] leading-4 text-cream/75 tabular-nums">
          <span>{vehicle.year} · {vehicle.km.toLocaleString("pt-BR")} km</span>
          <span className="whitespace-nowrap font-display text-[13.5px] font-bold text-cream">{chatVehiclePrice(vehicle)}</span>
        </p>
        <VehicleCardWhatsApp variant="chat-compact" vehicleId={vehicle.id} catalog={!vehicle.sold && vehicle.catalog === true} label={label} message={whatsappMessage} value={vehicle.sold ? 0 : vehicle.price} make={vehicle.brand} model={vehicle.model} year={vehicle.year} path={vehicle.href} showOnStockList trackingLabel="chat-card" campaign="chat" />
      </div>
      <IconArrowRight className="pointer-events-none h-4 w-4 shrink-0 text-cream/35 transition group-hover:translate-x-0.5 group-hover:text-cream/75 max-[419px]:hidden" />
    </article>
  );
}


function ChatResearchDetails({ research }: {
  research: import("@/lib/chat-research-data").ChatResearch;
}) {
  const [open, setOpen] = useState(false);
  if (research.unavailable) return null;
  const sources = [...new Map([
    ...(research.comparison?.sources ?? []),
    ...research.paragraphs.flatMap(paragraph => paragraph.sources),
  ].map(source => [source.href, source])).values()];
  if (!sources.length && !research.suggestionsHtml) return null;
  return (
    <details className="text-[12px] text-cream/80"
      onToggle={event => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer py-2 focus-visible:outline focus-visible:outline-2">
        Fontes dos dados do modelo
      </summary>
      <ul className="space-y-1 [overflow-wrap:anywhere]">
        {sources.map(source => (
          <li key={source.href}>
            <a href={source.href} target="_blank" rel="noopener noreferrer"
              className="block py-2 underline underline-offset-2">{source.title} ↗</a>
          </li>
        ))}
      </ul>
      {/* Sugestões do Google Search: exigidas pelos termos do grounding; só montam ao abrir o recolhível. */}
      {open && research.suggestionsHtml ? (
        <iframe title="Sugestões da pesquisa Google" sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer" srcDoc={research.suggestionsHtml}
          className="mb-2 h-28 w-full rounded-lg border-0 bg-white" />
      ) : null}
    </details>
  );
}

function ChatText({
  text,
  vehicles = [],
  stockHref = null,
  leadCreated = false,
  showWhatsApp = true,
  followups = [],
  onFollowup,
  onVehicleClick,
  onStockExplore,
  vehicleContext,
  handoff,
  research,
  userText,
  contextCards = [],
}: {
  text: string;
  userText?: string | null;
  contextCards?: ChatVehicleCard[];
  vehicles?: ChatVehicleCard[];
  stockHref?: string | null;
  leadCreated?: boolean;
  showWhatsApp?: boolean;
  followups?: string[];
  onFollowup?: (text: string) => void;
  onVehicleClick?: (vehicle: ChatVehicleCard) => void;
  onStockExplore?: () => void;
  vehicleContext?: ChatVehicleContext | null;
  handoff?: ChatHandoffContext;
  research?: import("@/lib/chat-research-data").ChatResearch;
}) {
  const source =
    vehicles.length > 0 ? polishChatReplyWithCards(text, vehicles) : text;
  const visible = displayChatText(source);
  const ctaVehicle = resolveChatWhatsAppVehicle(
    vehicleContext && !(vehicles.length === 1 && ["photos", "video"].includes(chatReplyCtaIntent(text, userText ?? "") ?? ""))
      ? {
          id: vehicleContext.id,
          label: vehicleContext.label,
          brand: vehicleContext.brand,
          model: vehicleContext.model,
          version: vehicleContext.version,
          year: vehicleContext.year,
          price: vehicleContext.price,
          path: vehicleContext.path,
          category: vehicleContext.category,
          sold: vehicleContext.sold,
          catalog: chatVehicleCatalogFlag(vehicleContext),
        }
      : null,
    vehicles,
  );
  const cta = showWhatsApp
    ? chatWhatsAppCta(text, ctaVehicle, {
        force: vehicles.length > 0,
        userText: userText ?? "",
        contextVehicle:
          vehicles.length === 0 && contextCards.length === 1
            ? resolveChatWhatsAppVehicle(null, contextCards)
            : null,
        handoff: {
          vehicles:
            vehicles.length > 0
              ? vehicles.map((vehicle) => ({
                  id: vehicle.id,
                  brand: vehicle.brand,
                  model: vehicle.model,
                  version: vehicle.version,
                  year: vehicle.year,
                  label: vehicle.title,
                  category: vehicle.category,
                  href: vehicle.href,
                  transmission: vehicle.transmission,
                  price: vehicle.sold ? null : vehicle.price,
                  sold: vehicle.sold,
                  catalog: vehicle.catalog,
                }))
              : handoff?.vehicles,
          priceLimit: handoff?.priceLimit,
          transmission: handoff?.transmission,
        },
      })
    : null;

  return (
    <>
      {visible ? <ChatBubbleBody text={visible} /> : null}
      {research ? <ChatResearchDetails research={research} /> : null}
      {leadCreated ? (
        <div
          role="status"
          className="flex min-h-11 items-center gap-2.5 rounded-xl bg-[#25D366]/[0.08] px-3.5 py-2.5 text-[13px] leading-snug text-cream/90 ring-1 ring-inset ring-[#25D366]/25"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#25D366] shadow-[0_0_0_3px_rgba(37,211,102,0.18)]"
            aria-hidden="true"
          />
          Contato registrado. A equipe continua com você no WhatsApp.
        </div>
      ) : null}
      {vehicles.length > 0 ? (
        <div className="space-y-1.5">
          {vehicles.map((vehicle) => (
            <ChatVehicleMini
              key={vehicle.id}
              vehicle={vehicle}
              onVehicleClick={onVehicleClick}
              handoff={handoff}
            />
          ))}
        </div>
      ) : null}
      {stockHref ? (
        <Link
          href={stockHref}
          prefetch={false}
          onClick={onStockExplore}
          className="group flex min-h-10 items-center justify-between gap-2 rounded-xl border border-white/[0.1] bg-white/[0.025] px-3.5 text-[13px] font-medium text-cream/90 transition hover:border-white/[0.2] hover:bg-white/[0.06] hover:text-cream touch-manipulation"
        >
          {chatStockExploreLabel(stockHref)}
          <IconArrowRight className="h-4 w-4 shrink-0 text-cream/80 transition group-hover:translate-x-0.5 group-hover:text-cream" />
        </Link>
      ) : null}
      {cta ? (
        <ChatWhatsAppButton
          href={cta.href}
          label={cta.label}
          benefit={cta.benefit}
          trackingLabel={cta.trackingLabel}
          vehicle={cta.vehicle !== undefined ? cta.vehicle : ctaVehicle}
          vehicles={cta.vehicles}
        />
      ) : null}
      {followups.length > 0 && onFollowup ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {followups.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => onFollowup(item)}
              className="min-h-11 rounded-full border border-white/20 px-4 text-[13px] font-medium text-cream/90 transition hover:border-white/25 hover:bg-white/[0.04] hover:text-cream active:bg-white/[0.06] touch-manipulation"
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

function AssistantRow({
  children,
  pending = false,
  latest = false,
  enter = false,
}: {
  children: ReactNode;
  pending?: boolean;
  latest?: boolean;
  enter?: boolean;
}) {
  return (
    <div
      className="min-w-0 space-y-2"
      data-chat-latest={latest ? "1" : undefined}
      data-chat-enter={enter ? "" : undefined}
    >
      {pending ? (
        <div className="w-fit rounded-[18px] rounded-tl-md bg-white/[0.06] px-4 py-3.5">
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function SiteChat() {
  const pathname = usePathname();
  const isVehiclePage = Boolean(
    pathname?.startsWith("/estoque/") && pathname !== "/estoque",
  );
  const [vehicleContext, setVehicleContext] =
    useState<ChatVehicleContext | null>(getChatVehicleContext);

  useEffect(() => {
    return subscribeChatVehicleContext(setVehicleContext);
  }, []);
  const isMoto = vehicleContext?.category === "moto";
  const vehicleNoun = isMoto ? "desta moto" : "deste carro";
  const vehiclePrep = isMoto ? "da" : "do";

  const activeSuggestions = vehicleContext
    ? vehicleContext.sold
      ? [
          "Avisar quando chegar similar",
          "Ver opções semelhantes",
          "Encomendar este modelo",
          "Falar com um consultor",
        ]
      : [
          `Financiamento ${vehiclePrep} ${vehicleContext.model}`,
          `Pedir vídeo no WhatsApp`,
          `Aceita meu usado na troca?`,
          `Garantia ${vehicleNoun}`,
        ]
    : isVehiclePage
      ? VEHICLE_SUGGESTIONS
      : SUGGESTIONS;

  const pageKey = chatPageKey(pathname);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([OPENING]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [autoSend, setAutoSend] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const [showLatest, setShowLatest] = useState(false);
  const [mobileDialog, setMobileDialog] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);
  const followScrollRef = useRef(true);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const requestRef = useRef<{
    controller: AbortController;
    history: ChatMessage[];
    question: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastTopRef = useRef(0);
  const userScrolledUpRef = useRef(false);
  const programmaticUntilRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef("launcher");
  const openRef = useRef(false);
  const messageCountRef = useRef(0);
  const lastIntentRef = useRef("other");
  const leadTrackedRef = useRef(false);
  const restoredRef = useRef(false);
  const sendingRef = useRef(false);
  const pageKeyRef = useRef(pageKey);
  const messagesRef = useRef(messages);
  // Só respostas criadas depois do envio animam; histórico restaurado entra sem efeito.
  const enterFromRef = useRef(Number.POSITIVE_INFINITY);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const store = readHistoryStore();
    const saved = historyForKey(store, pageKey);
    setMessages(saved);
    const unfinished = saved.at(-1);
    if (unfinished?.role === "user") {
      setDraft(unfinished.content);
      setFailure(
        "Esta pergunta ficou sem uma resposta concluída. Você pode rever a mensagem ou continuar com o consultor no WhatsApp.",
      );
    }
    messageCountRef.current = saved.filter(
      (item) => item.role === "user",
    ).length;
    try {
      const wasOpen = sessionStorage.getItem(CHAT_STORAGE_OPEN_KEY) === "1";
      if (wasOpen) {
        openRef.current = true;
        setOpen(true);
      }
    } catch {
      // Ignora erro de sessionStorage em ambientes restritos
    }
  }, [pageKey]);

  // Quando a conexão volta, troca o aviso de rede por um convite a tentar de novo.
  useEffect(() => {
    const onOnline = () =>
      setFailure((current) =>
        current === CHAT_OFFLINE_FAILURE ||
        current === CHAT_NETWORK_FAILURE ||
        current === CHAT_TIMEOUT_FAILURE
          ? CHAT_ONLINE_AGAIN
          : current,
      );
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    if (!restoredRef.current) return;
    if (pageKeyRef.current !== pageKey) return;
    if (!pending) saveHistoryForKey(pageKey, messages);
  }, [messages, pageKey, pending]);

  useEffect(() => {
    if (!restoredRef.current) return;
    if (pageKeyRef.current === pageKey) return;
    const previousKey = pageKeyRef.current;
    const active = requestRef.current;
    requestRef.current = null;
    active?.controller.abort();
    sendingRef.current = false;
    setPending(false);
    setFailure(null);
    setDraft("");
    followScrollRef.current = true;
    setShowLatest(false);
    pageKeyRef.current = pageKey;
    saveHistoryForKey(previousKey, active?.history ?? messagesRef.current);
    const store = readHistoryStore();
    const next = historyForKey(store, pageKey);
    setMessages(next);
    if (next.at(-1)?.role === "user") {
      setDraft(next.at(-1)!.content);
      setFailure(
        "Esta pergunta ficou sem uma resposta concluída. Você pode rever a mensagem ou continuar com o consultor no WhatsApp.",
      );
    }
    messageCountRef.current = next.filter(
      (item) => item.role === "user",
    ).length;
    leadTrackedRef.current = false;
    lastIntentRef.current = "other";
  }, [pageKey]);

  useEffect(() => {
    try {
      if (open) {
        sessionStorage.setItem(CHAT_STORAGE_OPEN_KEY, "1");
      } else if (restoredRef.current) {
        sessionStorage.removeItem(CHAT_STORAGE_OPEN_KEY);
      }
    } catch {
      // Ignora
    }
  }, [open]);

  useEffect(
    () => () => {
      requestRef.current?.controller.abort();
      requestRef.current = null;
    },
    [],
  );

  function openChat(source: string) {
    sourceRef.current = source || "site";
    if (!openRef.current) {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      followScrollRef.current = true;
      openRef.current = true;
      trackChatEvent("ChatOpen", {
        source: sourceRef.current,
        message_count: messageCountRef.current,
      });
    }
    setOpen(true);
  }

  function closeChat() {
    if (openRef.current) {
      trackChatEvent("ChatClose", {
        source: sourceRef.current,
        message_count: messageCountRef.current,
      });
    }
    openRef.current = false;
    setOpen(false);
    requestAnimationFrame(() => {
      const previous = returnFocusRef.current;
      const target =
        previous?.isConnected && previous.getClientRects().length
          ? previous
          : Array.from(
              document.querySelectorAll<HTMLElement>(
                `[aria-label="${CHAT_HELP_LABEL}"], .site-chat-launcher`,
              ),
            ).find((node) => node.getClientRects().length);
      target?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    function applyRequest(request: SiteChatOpenRequest | null) {
      if (!request) return;
      const prompt = request.prompt?.trim().slice(0, 800);
      if (prompt && request.send) setAutoSend(prompt);
      else if (prompt) setDraft(prompt);
      openChat(request.source);
    }

    function onOpen(event: Event) {
      applyRequest((event as CustomEvent<SiteChatOpenRequest>).detail ?? null);
    }

    window.addEventListener(SITE_CHAT_OPEN_EVENT, onOpen);
    applyRequest(consumeSiteChatOpenRequest());
    return () => window.removeEventListener(SITE_CHAT_OPEN_EVENT, onOpen);
  }, []);

  // Pergunta vinda da home (sugestão ou campo do hero): envia assim que o chat abre.
  useEffect(() => {
    if (!open || !autoSend || pending) return;
    const text = autoSend;
    setAutoSend(null);
    void send(text, "suggestion");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoSend, pending]);

  function scrollToLatest(smooth = false) {
    const node = listRef.current;
    if (!node) return;
    const animate =
      smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    programmaticUntilRef.current = performance.now() + (animate ? 500 : 120);
    node.scrollTo({
      top: node.scrollHeight,
      behavior: animate ? "smooth" : "instant",
    });
    lastTopRef.current = node.scrollTop;
  }

  function syncLatestButton() {
    const node = listRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    setShowLatest(
      userScrolledUpRef.current && distance > 160 && messagesRef.current.length > 1,
    );
  }

  useEffect(() => {
    if (open && followScrollRef.current) scrollToLatest(pending);
  }, [open, messages, pending]);

  useEffect(() => {
    // Cards e fotos carregam depois do texto: acompanha o crescimento do conteúdo.
    const content = contentRef.current;
    if (!open || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followScrollRef.current) scrollToLatest(requestRef.current !== null);
      else syncLatestButton();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Focus a control without opening the mobile keyboard on launch.
    shellRef.current
      ?.querySelector<HTMLButtonElement>("[aria-label='Fechar chat']")
      ?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 112)}px`;
  }, [draft, open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeChat();
      if (
        event.key !== "Tab" ||
        window.matchMedia("(min-width: 1024px)").matches
      )
        return;
      const panel = shellRef.current?.querySelector<HTMLElement>("[role='dialog']");
      if (panel) handleFocusTrap(event, panel);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      document.body.removeAttribute("data-chat-open");
      document.body.removeAttribute("data-chat-keyboard");
      return;
    }
    document.body.setAttribute("data-chat-open", "");
    return () => {
      document.body.removeAttribute("data-chat-open");
      document.body.removeAttribute("data-chat-keyboard");
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const shell = shellRef.current;
    const viewport = window.visualViewport;
    if (!shell || !viewport) return;
    const previousOverflow = document.body.style.overflow;
    const desktopQuery = window.matchMedia("(min-width: 1024px)");

    const clearShell = () => {
      document.body.removeAttribute("data-chat-keyboard");
      shell.style.top = "";
      shell.style.height = "";
      shell.style.bottom = "";
      shell.style.left = "";
      shell.style.width = "";
      shell.style.right = "";
    };

    let keyboardWasOpen = false;
    const sync = () => {
      setMobileDialog(!desktopQuery.matches);
      const { keyboardOpen } = chatMobileKeyboardCovered({
        innerHeight: window.innerHeight,
        viewportHeight: viewport.height,
        viewportOffsetTop: viewport.offsetTop,
      });
      document.body.style.overflow =
        keyboardOpen || !desktopQuery.matches ? "hidden" : previousOverflow;
      if (!keyboardOpen) {
        keyboardWasOpen = false;
        clearShell();
        return;
      }
      document.body.setAttribute("data-chat-keyboard", "");
      const frame = chatKeyboardShellStyle({
        viewportHeight: viewport.height,
        viewportOffsetTop: viewport.offsetTop,
        viewportWidth: viewport.width,
        viewportOffsetLeft: viewport.offsetLeft,
      });
      shell.style.top = `${frame.top}px`;
      shell.style.height = `${frame.height}px`;
      shell.style.bottom = "auto";
      if (frame.left != null && frame.width != null) {
        shell.style.left = `${frame.left}px`;
        shell.style.width = `${frame.width}px`;
        shell.style.right = "auto";
      } else {
        shell.style.left = "";
        shell.style.width = "";
        shell.style.right = "";
      }
      if (!keyboardWasOpen) {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      }
      keyboardWasOpen = true;
    };

    sync();
    desktopQuery.addEventListener("change", sync);
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      desktopQuery.removeEventListener("change", sync);
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      clearShell();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function commitAssistant(
    data: {
      reply?: string;
      vehicles?: unknown;
      stockHref?: unknown;
      leadCreated?: unknown;
      research?: unknown;
    },
    intent: string,
    replaceLastAssistant: boolean,
  ) {
    const stockHref =
      typeof data.stockHref === "string" &&
      data.stockHref.startsWith("/estoque")
        ? data.stockHref
        : null;
    const vehicles = readVehicleCards(data.vehicles);
    const leadCreated = data.leadCreated === true;
    if (vehicles.length > 0) {
      trackChatEvent("ChatStockShown", {
        source: sourceRef.current,
        intent,
        vehicle_ids: vehicles.map((vehicle) => vehicle.id),
        result_count: vehicles.length,
        message_count: messageCountRef.current,
      });
    }
    if (leadCreated && !leadTrackedRef.current) {
      leadTrackedRef.current = true;
      trackChatEvent("ChatLeadCreated", {
        source: sourceRef.current,
        intent,
        message_count: messageCountRef.current,
      });
      trackLead({
        content_ids: [],
        content_name: "chatbot-site",
      });
    }
    const next: ChatMessage = {
      role: "assistant",
      content: data.reply?.trim() || CHAT_FALLBACK_REPLY,
      vehicles,
      stockHref,
      leadCreated,
      research: readChatResearch(data.research),
    };
    setMessages((current) => {
      if (
        replaceLastAssistant &&
        current[current.length - 1]?.role === "assistant"
      ) {
        return [...current.slice(0, -1), next];
      }
      return [...current, next];
    });
  }

  async function send(
    text: string,
    origin: "typed" | "suggestion" | "followup" = "typed",
  ) {
    const mensagem = text.trim();
    if (!mensagem || pending || sendingRef.current) return;
    sendingRef.current = true;

    const intent = classifyChatIntent(mensagem);
    lastIntentRef.current = intent;
    trackEvent("chat_message_sent", { intent, origin });
    const isFirst = messageCountRef.current === 0;
    messageCountRef.current += 1;
    if (isFirst) {
      trackChatEvent("ChatFirstMessage", {
        source: sourceRef.current,
        intent,
        message_count: 1,
      });
    }
    if (origin === "followup") {
      trackChatEvent("ChatFollowupClick", {
        source: sourceRef.current,
        intent,
        message_count: messageCountRef.current,
      });
    }

    // Reenvio após erro: a tentativa anterior da mesma pergunta não conta duas vezes.
    const priorMessages = withoutFailedAttempt(messages, mensagem);
    const nextHistory = [
      ...priorMessages,
      { role: "user" as const, content: mensagem },
    ];
    setMessages(nextHistory);
    saveHistoryForKey(pageKeyRef.current, nextHistory);
    setDraft("");
    setPending(true);

    const controller = new AbortController();
    const active = { controller, history: nextHistory, question: mensagem };
    requestRef.current = active;
    const timer = window.setTimeout(() => controller.abort("timeout"), 45_000);
    let streamed = false;
    enterFromRef.current = nextHistory.length;
    // Mantém o indicador de digitando por um instante mínimo; respostas lentas não esperam mais nada.
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let revealGate: Promise<void> = reduceMotion
      ? Promise.resolve()
      : new Promise((resolve) => window.setTimeout(resolve, 500));
    followScrollRef.current = true;
    setShowLatest(false);
    setFailure(null);
    setFailedMessage(null);
    try {
      const data = await requestChatReply(
        {
          mensagem,
          previousVehicleIds: lastShownChatVehicles(priorMessages).map(vehicle => vehicle.id),
          ...chatSearchContext(priorMessages),
          vehicleId: resolveChatRequestVehicleId({
            mensagem,
            pageVehicleId: vehicleContext?.id,
            lastSingleCardId: lastSingleChatVehicleId(priorMessages),
            shownCards: lastShownChatVehicles(priorMessages),
          }),
          historico: priorMessages
            .filter(
              (item, index) => index !== 0 || item.content !== OPENING.content,
            )
            .slice(-12)
            .map(({ role, content }) => ({ role, content })),
        },
        controller.signal,
        (text) => {
          if (requestRef.current !== active) return;
          streamed = true;
          revealGate = revealGate.then(() => {
            if (requestRef.current !== active) return;
            setMessages((current) => {
              const last = current[current.length - 1];
              if (last?.role === "assistant")
                return [
                  ...current.slice(0, -1),
                  { ...last, content: last.content + text },
                ];
              return [...current, { role: "assistant", content: text }];
            });
          });
        },
      );
      await revealGate;
      if (requestRef.current === active)
        commitAssistant(data, intent, streamed);
    } catch (error) {
      if (requestRef.current !== active) return;
      setMessages(nextHistory);
      setDraft((current) => current || mensagem);
      const reply = chatFailureMessage(error, navigator.onLine, displayChatText);
      setFailedMessage(mensagem);
      setFailure(reply);
    } finally {
      window.clearTimeout(timer);
      if (requestRef.current === active) {
        requestRef.current = null;
        sendingRef.current = false;
        setPending(false);
      }
    }
  }

  function stopReply() {
    const active = requestRef.current;
    if (!active) return;
    requestRef.current = null;
    active.controller.abort();
    sendingRef.current = false;
    setPending(false);
    setMessages((current) => {
      const last = current[current.length - 1];
      if (
        current.length > active.history.length &&
        last?.role === "assistant" &&
        last.content.trim().length > 0
      ) {
        return current;
      }
      return active.history;
    });
    setDraft((current) => current || active.question);
    setFailedMessage(active.question);
    setFailure(
      "Resposta interrompida. Sua mensagem ficou no campo. Se você já informou seu contato, confirme o atendimento com o consultor no WhatsApp.",
    );
  }

  const started = messages.length > 1;
  const sessionHints = chatSessionHints(messages);
  const lastChatCards = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "assistant" && (message.vehicles?.length ?? 0) > 0,
    )?.vehicles;
  const pageCatalogContext = vehicleContext
    ? {
        ...vehicleContext,
        catalog: chatVehicleCatalogFlag(vehicleContext),
      }
    : null;
  const headerLeadVehicle = resolveChatWhatsAppVehicle(
    pageCatalogContext,
    lastChatCards ?? [],
  );
  const headerLeadVehicles =
    !headerLeadVehicle && !vehicleContext?.sold ? lastChatCards : undefined;
  const headerWhatsAppHref = whatsappUrl(
    chatHeaderWhatsAppMessage({
      cards: lastChatCards,
      pageMessage: vehicleContext ? pageWhatsAppMessage(vehicleContext) : null,
      priceLimit: sessionHints.priceLimit,
      transmission: sessionHints.transmission,
    }),
    {
      campaign: "chat",
      content: whatsappContentFromVehicle({
        id: lastChatCards?.[0]?.id ?? vehicleContext?.id,
        path: lastChatCards?.[0]?.href ?? vehicleContext?.path,
      }),
      car: headerLeadVehicle
        ? {
            id: headerLeadVehicle.id,
            path: headerLeadVehicle.path,
            brand: headerLeadVehicle.brand,
            model: headerLeadVehicle.model || headerLeadVehicle.label,
          }
        : undefined,
    },
  );
  const showSuggestions = !started && !pending;
  const canSend = !pending && !sendingRef.current && draft.trim().length >= 2;
  const lastIsAssistant = messages[messages.length - 1]?.role === "assistant";
  const showTyping = pending && !lastIsAssistant;

  function resetConversation() {
    if (pending || sendingRef.current) return;
    // Nova conversa zera o histórico local. O próximo POST vai sem orçamento, câmbio ou intenção.
    messageCountRef.current = 0;
    lastIntentRef.current = "other";
    leadTrackedRef.current = false;
    setMessages([OPENING]);
    setDraft("");
    setFailure(null);
    setFailedMessage(null);
    followScrollRef.current = true;
    setShowLatest(false);
    setVisitOpen(false);
    userScrolledUpRef.current = false;
    lastTopRef.current = 0;
    writeHistoryStore(emptyHistory());
  }

  return (
    <div
      ref={shellRef}
      className={`site-chat pointer-events-none fixed z-[60] flex flex-col items-end [&_a:focus-visible]:outline-none [&_a:focus-visible]:ring-2 [&_a:focus-visible]:ring-cream [&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-cream [&_summary:focus-visible]:ring-2 [&_summary:focus-visible]:ring-cream${
        open ? " is-open" : ""
      }`}
    >
      {open ? (
        <section
          role="dialog"
          aria-labelledby="site-chat-title"
          aria-modal={mobileDialog || undefined}
          className="site-chat-panel pointer-events-auto flex min-h-0 w-full flex-col overflow-hidden rounded-[22px] border border-white/[0.1] bg-asphalt shadow-[0_32px_90px_-16px_rgba(0,0,0,0.88),0_0_0_1px_rgba(255,255,255,0.04)]"
          aria-busy={pending}
        >
          <header role="presentation" className="relative shrink-0 border-b border-white/[0.08] bg-asphalt/95 backdrop-blur-sm">
            <div
              className="absolute inset-x-0 top-0 h-[2px] bg-brand-gradient"
              aria-hidden="true"
            />
            <div className="flex items-center gap-2.5 py-2.5 pl-3.5 pr-2 sm:pl-4 sm:pr-2.5">
              <ChatLogo />
              <div className="min-w-0 flex-1">
                <p
                  id="site-chat-title"
                  className="truncate font-display text-[15px] font-semibold leading-5 tracking-[-0.015em] text-cream"
                >
                  {ASSISTANT_NAME}
                </p>
                <p
                  className="mt-0.5 truncate text-[11.5px] leading-4 text-cream/65"
                  title="Assistente virtual"
                >
                  Assistente virtual
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <ChatVehicleLeadWrapper vehicle={headerLeadVehicle} vehicles={headerLeadVehicles}>
                  <a
                    href={headerWhatsAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    {...whatsappPreconnectHandlers(headerWhatsAppHref)}
                    onClick={() => trackWhatsAppClick("chat", chatFunnelRef(headerLeadVehicle))}
                    className="relative flex h-9 w-9 items-center justify-center rounded-full before:absolute before:-inset-1 before:content-[''] bg-[#25D366]/[0.1] text-[#25D366] ring-1 ring-inset ring-[#25D366]/25 transition hover:bg-[#25D366]/20 active:bg-[#25D366]/25 touch-manipulation"
                    aria-label="Falar com um vendedor no WhatsApp"
                  >
                    <IconWhatsApp className="h-[18px] w-[18px]" />
                  </a>
                </ChatVehicleLeadWrapper>
                {started ? <button type="button" onClick={resetConversation} disabled={pending} aria-label="Nova conversa" title="Nova conversa" className="relative flex h-9 w-9 items-center justify-center rounded-full text-cream/70 transition hover:bg-white/[0.08] hover:text-cream before:absolute before:-inset-1 before:content-['']"><IconRefresh className="h-4 w-4" /></button> : null}
                <button
                  type="button"
                  onClick={closeChat}
                  className="relative flex h-9 w-9 items-center justify-center rounded-full before:absolute before:-inset-1 before:content-[''] text-cream/70 transition hover:bg-white/[0.08] hover:text-cream active:bg-white/[0.12] touch-manipulation"
                  aria-label="Fechar chat"
                >
                  <IconClose className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            {vehicleContext ? (
              <div className="flex items-center gap-3 border-t border-white/[0.07] bg-white/[0.02] py-2 pl-4 pr-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-[12.5px] font-medium leading-5 text-cream/95">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${vehicleContext.sold ? "bg-cream/60" : "bg-brand"}`} aria-hidden="true" />
                    {vehicleContext.sold ? "Vendido · " : ""}
                    {vehicleContext.label}
                    {vehicleContext.year ? ` ${vehicleContext.year}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    void send(
                      vehicleContext.sold
                        ? `Vi que ${isMoto ? "a" : "o"} ${vehicleContext.label}${vehicleContext.year ? ` ${vehicleContext.year}` : ""} foi vendid${isMoto ? "a" : "o"}. Podem me avisar quando chegar outro similar no estoque?`
                        : `Tenho interesse ${isMoto ? "na" : "no"} ${vehicleContext.label}${vehicleContext.year ? ` ${vehicleContext.year}` : ""}. Gostaria de mais informações sobre ${isMoto ? "ela" : "ele"}.`,
                      "suggestion",
                    )
                  }
                  className={`relative inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[11.5px] before:absolute before:-inset-y-2 before:content-[''] font-semibold transition disabled:opacity-50 touch-manipulation ${
                    vehicleContext.sold
                      ? "bg-white/[0.08] text-cream/80 ring-1 ring-inset ring-white/[0.15] hover:bg-white/[0.14]"
                      : "bg-brand/15 text-brand-light ring-1 ring-inset ring-brand/35 hover:bg-brand/25"
                  }`}
                >
                  {vehicleContext.sold
                    ? "Avisar quando chegar"
                    : "Perguntar sobre"}
                </button>
              </div>
            ) : null}
          </header>

          <div className="relative flex min-h-0 flex-1">
          <div
            tabIndex={-1}
            role="region"
            aria-label="Conversa"
            ref={listRef}
            className="site-chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-4"
            onWheel={(event) => { if (event.deltaY < 0) programmaticUntilRef.current = 0; }}
            onTouchStart={() => { programmaticUntilRef.current = 0; }}
            onScroll={(event) => {
              const node = event.currentTarget;
              const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
              const movedUp = node.scrollTop < lastTopRef.current - 4;
              lastTopRef.current = node.scrollTop;
              if (performance.now() < programmaticUntilRef.current) return;
              if (distance < 4) { followScrollRef.current = true; userScrolledUpRef.current = false; }
              else if (movedUp) { followScrollRef.current = false; userScrolledUpRef.current = true; }
              setShowLatest(userScrolledUpRef.current && distance > 160 && messages.length > 1);
            }}
          >
            <div ref={contentRef} className="space-y-4">
            {messages.map((message, index) => {
              const latest = index === messages.length - 1;
              return message.role === "user" ? (
                <div
                  key={`user-${index}`}
                  className="flex justify-end pl-10"
                  data-chat-latest={latest ? "1" : undefined}
                >
                  <p className="whitespace-pre-wrap rounded-[18px] rounded-tr-md bg-brand px-3.5 py-2.5 text-[14px] leading-[1.48] text-white shadow-[0_8px_20px_-12px_rgba(232,24,28,0.85),inset_0_1px_0_rgba(255,255,255,0.16)] [overflow-wrap:anywhere]">
                    {message.content}
                  </p>
                </div>
              ) : (
                <AssistantRow key={`assistant-${index}`} latest={latest} enter={index >= enterFromRef.current}>
                  {index === 0 && message.content === OPENING.content ? (
                    started ? (
                      <p className="text-[13px] leading-[1.5] text-cream/70">
                        {OPENING.content}
                      </p>
                    ) : (
                      <div className="rounded-2xl border border-white/[0.09] bg-gradient-to-b from-brand/[0.08] via-white/[0.035] to-white/[0.02] p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-light">
                          Ajuda para escolher
                        </p>
                        <h2 className="mt-1.5 font-display text-[19px] font-semibold leading-[1.2] tracking-[-0.025em] text-cream">
                          Vamos encontrar o seu próximo veículo.
                        </h2>
                        <p className="mt-2 text-[13.5px] leading-[1.52] text-cream/78">
                          {OPENING.content}
                        </p>
                      </div>
                    )
                  ) : (
                    <ChatText
                      text={message.content}
                      vehicles={message.vehicles}
                      stockHref={message.stockHref}
                      leadCreated={message.leadCreated}
                      research={message.research}
                      showWhatsApp={!latest || !pending}
                      userText={
                        messages
                          .slice(0, index)
                          .reverse()
                          .find((item) => item.role === "user")?.content ?? ""
                      }
                      contextCards={
                        messages
                          .slice(0, index)
                          .reverse()
                          .find((item) => item.role === "assistant" && (item.vehicles?.length ?? 0) > 0)
                          ?.vehicles ?? []
                      }
                      vehicleContext={vehicleContext}
                      followups={[]}
                      onFollowup={(item) => void send(item, "followup")}
                      onVehicleClick={(vehicle) => {
                        trackChatEvent("ChatVehicleClick", {
                          source: sourceRef.current,
                          intent: lastIntentRef.current,
                          vehicle_ids: [vehicle.id],
                          message_count: messageCountRef.current,
                        });
                      }}
                      onStockExplore={() => {
                        trackChatEvent("ChatStockExplore", {
                          source: sourceRef.current,
                          intent: lastIntentRef.current,
                          result_count: message.vehicles?.length ?? 0,
                          message_count: messageCountRef.current,
                        });
                      }}
                      handoff={sessionHints}
                    />
                  )}
                </AssistantRow>
              );
            })}
            {showTyping ? (
              <AssistantRow pending>
                <span className="sr-only">Digitando</span>
                <span className="site-chat-typing" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              </AssistantRow>
            ) : null}
            {showSuggestions ? (
              <div className="!mt-4">
                <p className="mb-2.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-cream/60">
                  Por onde você quer começar?
                </p>
                <ul className="grid grid-cols-2 gap-2">
                  {activeSuggestions.map((suggestion, index) => (
                    <li key={suggestion}>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          void send(
                            resolveSuggestionPrompt(suggestion, vehicleContext),
                            "suggestion",
                          )
                        }
                        className="group flex h-full min-h-[70px] w-full flex-col items-start justify-between gap-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3 text-left text-[13px] font-medium leading-snug text-cream/90 transition hover:border-brand/40 hover:bg-white/[0.06] hover:text-cream active:bg-white/[0.08] touch-manipulation"
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-cream/70 transition group-hover:bg-brand/15 group-hover:text-brand-light" aria-hidden="true">
                          <SuggestionIcon text={suggestion} index={index} />
                        </span>
                        <span>{suggestion}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            </div>
          </div>

          <p role="status" aria-live="polite" className="sr-only">
            {chatLiveAnnouncement(messages, pending)}
          </p>
          {showLatest ? <button type="button" data-chat-scroll-latest="" aria-label="Ver última resposta" title="Ver última resposta" className="absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-asphalt/90 text-cream shadow-lg backdrop-blur transition hover:border-brand hover:bg-brand active:scale-95 touch-manipulation animate-[fadeIn_.15s_ease_both] motion-reduce:animate-none" onClick={() => {
            followScrollRef.current = true; userScrolledUpRef.current = false; setShowLatest(false); scrollToLatest(true); listRef.current?.focus({ preventScroll: true });
          }}><svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button> : null}
          </div>
          {visitOpen ? <ChatVisitPanel initialVehicle={vehicleContext && !vehicleContext.sold ? [vehicleContext.label, vehicleContext.year].filter(Boolean).join(" ") : lastChatCards?.[0]?.title} funnel={vehicleContext && !vehicleContext.sold ? chatFunnelRef() : undefined} onClose={() => setVisitOpen(false)} /> : null}
          <div role="toolbar" aria-label="Ações rápidas" data-chat-quick-actions="" className="flex shrink-0 gap-1.5 overflow-x-auto border-t border-white/[0.06] bg-asphalt/95 px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button type="button" aria-pressed={visitOpen} aria-expanded={visitOpen} aria-controls="chat-visit-panel" onClick={() => setVisitOpen(!visitOpen)} className={`${QUICK_ACTION_CLASS} ${visitOpen ? "border-brand/60 bg-brand/15 text-cream" : ""}`}>Marcar visita</button>
            <ChatVehicleLeadWrapper vehicle={headerLeadVehicle} vehicles={headerLeadVehicles}>
              <a href={headerWhatsAppHref} target="_blank" rel="noopener noreferrer" onClick={() => trackWhatsAppClick("chat", chatFunnelRef(headerLeadVehicle))} className={QUICK_ACTION_CLASS}><IconWhatsApp className="h-3.5 w-3.5 text-[#25D366]" />Falar no WhatsApp</a>
            </ChatVehicleLeadWrapper>
            <Link href="/estoque" prefetch={false} onClick={() => trackChatEvent("ChatStockExplore", { source: sourceRef.current, intent: lastIntentRef.current, message_count: messageCountRef.current })} className={QUICK_ACTION_CLASS}>Ver estoque<IconArrowRight className="h-3.5 w-3.5 text-cream/55" /></Link>
            {vehicleContext && started ? activeSuggestions.slice(0, 2).map(suggestion => <button key={suggestion} type="button" disabled={pending} onClick={() => void send(resolveSuggestionPrompt(suggestion, vehicleContext), "suggestion")} className={QUICK_ACTION_CLASS}>{suggestion}</button>) : null}
          </div>
          {failure ? (
            <div
              role="alert"
              className="mx-3 mb-2 max-h-40 shrink-0 overflow-y-auto rounded-2xl border border-white/[0.12] bg-white/[0.045] px-3.5 py-2.5 text-[12px] leading-5 text-cream/85"
            >
              <p>{failure}</p>
              <div className="mt-1 flex flex-wrap gap-x-4">
                {failedMessage ? (
                  <button
                    type="button"
                    disabled={pending}
                    className="min-h-11 font-semibold text-brand-light underline underline-offset-4 disabled:opacity-60"
                    onClick={() => void send(failedMessage)}
                  >
                    Tentar novamente
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-h-11 font-semibold underline underline-offset-4"
                  onClick={() => inputRef.current?.focus()}
                >
                  Rever mensagem
                </button>
                <ChatVehicleLeadWrapper vehicle={headerLeadVehicle} vehicles={headerLeadVehicles}>
                  <a
                    href={headerWhatsAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    {...whatsappPreconnectHandlers(headerWhatsAppHref)}
                    onClick={() => trackWhatsAppClick("chat", chatFunnelRef(headerLeadVehicle))}
                    className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-[#25D366]"
                  >
                    <IconWhatsApp className="h-4 w-4" />
                    Falar no WhatsApp
                  </a>
                </ChatVehicleLeadWrapper>
              </div>
            </div>
          ) : null}
          <form
            data-chat-composer=""
            className="shrink-0 bg-asphalt px-3 pb-1 pt-1"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <label htmlFor="site-chat-input" className="sr-only">
              Mensagem
            </label>
            <div className="flex items-end gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.045] p-1.5 pl-3.5 transition focus-within:border-brand/55 focus-within:bg-white/[0.06] focus-within:shadow-[0_0_0_3px_rgba(232,24,28,0.14)]">
              <textarea
                ref={inputRef}
                id="site-chat-input"
                value={draft}
                onFocus={() => {
                  window.setTimeout(() => {
                    if (followScrollRef.current) scrollToLatest();
                  }, 280);
                }}
                enterKeyHint="send"
                inputMode="text"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    if (!pending) void send(draft);
                  }
                }}
                placeholder={
                  vehicleContext
                    ? vehicleContext.sold
                      ? `Procurando similar a ${isMoto ? "esta" : "este"} ${vehicleContext.model}?`
                      : isMoto
                        ? `Dúvida sobre a ${vehicleContext.model}?`
                        : `Dúvida sobre o ${vehicleContext.model}?`
                    : "Ex.: HB20 até 70 mil"
                }
                maxLength={800}
                rows={1}
                autoComplete="off"
                className="min-h-11 max-h-28 min-w-0 flex-1 resize-none bg-transparent py-[11px] text-base leading-[22px] text-cream outline-none placeholder:text-cream/65 disabled:opacity-60"
              />
              {pending ? (
              <button
                key="stop"
                type="button"
                onClick={stopReply}
                aria-label="Parar resposta"
                title="Parar resposta"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.1] text-cream transition hover:bg-white/[0.16] active:bg-white/[0.2] touch-manipulation"
              >
                <span aria-hidden="true" className="h-3.5 w-3.5 rounded-[3px] bg-current" />
              </button>
              ) : (
              <button
                key="send"
                type="submit"
                disabled={!canSend}
                aria-label="Enviar"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_16px_-8px_rgba(232,24,28,0.8)] transition hover:bg-[#F0282C] active:bg-[#C8121A] disabled:bg-white/[0.06] disabled:text-cream/30 disabled:shadow-none touch-manipulation"
              >
                <IconSend className="h-5 w-5" />
              </button>
              )}
            </div>
            <div data-chat-footer="" className="flex h-6 items-center justify-between gap-2 px-1 text-[11px] text-cream/55">
              <p>Respostas automáticas · confirme no WhatsApp</p>
            </div>
          </form>
        </section>
      ) : null}

      {!open ? (
        <SiteSupportFloat onOpenAssistant={() => openChat("launcher")} />
      ) : null}
    </div>
  );
}
