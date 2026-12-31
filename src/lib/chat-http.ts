import { NextResponse } from "next/server";
import { hasTrustedMutationOrigin } from "@/lib/admin-request-origin";
import type { ChatTurn } from "@/lib/chat-gemini";
import { logChatTurn } from "@/lib/chat-metrics";
import { CHAT_FALLBACK_REPLY, CHAT_WHATSAPP_URL } from "@/lib/chat-prompt";
import { ABUSE_LIMIT_REPLIES } from "@/lib/chat-replies";
import { clientIp } from "@/lib/client-ip";
import {
  applyChatSessionCookie,
  checkChatIpRateLimit,
  checkChatRateLimit,
  getOrCreateChatSession,
} from "@/lib/chat-session";
import { catchUpStreamText, encodeSse } from "@/lib/chat-stream";
import type { ChatVehicleRecord } from "@/lib/chat-stock";
import { loadCachedChatStock, loadCachedChatSoldStock } from "@/lib/chat-stock-cache";
import type { ChatSoldVehicle } from "@/lib/chat-sold";
import { runChatTurn, type ChatTurnResult } from "@/lib/chat-turn";
import { readChatResearch } from "@/lib/chat-research-data";
import type { RateLimitResult } from "@/lib/rate-limit";
import { getSiteStats } from "@/lib/vehicles";

export const CHAT_MAX_MESSAGE = 800;
export const CHAT_MAX_HISTORY = 12;

export function chatHealthPayload() {
  return { ok: true as const };
}

export type ChatPostDeps = {
  getSession: () => Promise<{ id: string; fresh: boolean }>;
  checkLimit: (sessionId: string) => Promise<RateLimitResult>;
  /** Limite por IP: quem apaga o cookie não ganha mensagens novas. */
  checkIpLimit?: (ip: string) => Promise<RateLimitResult>;
  loadStock: () => Promise<ChatVehicleRecord[]>;
  loadSoldStock?: () => Promise<ChatSoldVehicle[]>;
  loadSalesCount?: () => Promise<number>;
  runTurn: (
    input: Parameters<typeof runChatTurn>[0],
  ) => Promise<ChatTurnResult>;
};

export const defaultChatPostDeps: ChatPostDeps = {
  getSession: getOrCreateChatSession,
  checkLimit: checkChatRateLimit,
  checkIpLimit: checkChatIpRateLimit,
  loadStock: loadCachedChatStock,
  loadSoldStock: loadCachedChatSoldStock,
  loadSalesCount: async () => (await getSiteStats()).sales,
  runTurn: runChatTurn,
};

function json(
  session: { id: string; fresh: boolean },
  payload: Record<string, unknown>,
  status = 200,
  headers?: HeadersInit,
) {
  return applyChatSessionCookie(
    NextResponse.json(payload, { status, headers }),
    session,
  );
}

function publicResult(result: ChatTurnResult) {
  const research = readChatResearch(result.research);
  return {
    reply: result.reply,
    leadCreated: result.leadCreated,
    vehicles: result.vehicles,
    stockHref: result.stockHref,
    ...(typeof result.hasAutomaticInStock === "boolean"
      ? { hasAutomaticInStock: result.hasAutomaticInStock }
      : {}),
    ...(research ? { research } : {}),
  };
}

export function wantsChatStream(request: Request, body: { stream?: unknown }) {
  if (body.stream === true) return true;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/event-stream");
}

function sseResponse(
  session: { id: string; fresh: boolean },
  stream: ReadableStream<Uint8Array>,
) {
  return applyChatSessionCookie(
    new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    }),
    session,
  );
}

export function readChatTurns(raw: unknown, limit = CHAT_MAX_HISTORY): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ChatTurn[] = [];
  for (const item of raw.slice(-limit)) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: string }).role;
    const content = String((item as { content?: string }).content ?? "").trim();
    if ((role === "user" || role === "assistant") && content) {
      turns.push({ role, content: content.slice(0, CHAT_MAX_MESSAGE) });
    }
  }
  return turns;
}

export function handleChatGet() {
  return NextResponse.json(chatHealthPayload());
}

export async function handleChatPost(
  request: Request,
  deps: ChatPostDeps = defaultChatPostDeps,
) {
  if (!hasTrustedMutationOrigin(request)) {
    return NextResponse.json(
      { error: "Origem inválida." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  let session = { id: "anon", fresh: false };
  try {
    session = await deps.getSession();
    const ip = clientIp(request.headers);
    let limited = await deps.checkLimit(session.id);
    if (limited.ok && ip && deps.checkIpLimit) {
      limited = await deps.checkIpLimit(ip);
    }
    if (limited.unavailable) throw new Error("Limitador compartilhado indisponível");
    if (!limited.ok) {
      return json(
        session,
        {
          reply: ABUSE_LIMIT_REPLIES.rateLimited,
          leadCreated: false,
          vehicles: [],
          stockHref: null,
        },
        429,
        { "Retry-After": String(Math.max(1, limited.retryAfterSec ?? 60)) },
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      mensagem?: unknown;
      historico?: unknown;
      vehicleId?: unknown;
      previousVehicleIds?: unknown;
      shownVehicleIds?: unknown;
      searchHistory?: unknown;
      stream?: unknown;
    };
    const vehicleId =
      typeof body.vehicleId === "string" && body.vehicleId.trim()
        ? body.vehicleId.trim().slice(0, 100)
        : undefined;
    const mensagem = String(body.mensagem ?? "")
      .trim()
      .slice(0, CHAT_MAX_MESSAGE);
    if (mensagem.length < 2) {
      return json(
        session,
        {
          reply: "Pode escrever sua dúvida — marca, modelo ou faixa de preço.",
          leadCreated: false,
          vehicles: [],
          stockHref: null,
        },
        400,
      );
    }

    const historico = readChatTurns(body.historico);
    const searchHistory = Array.isArray(body.searchHistory)
      ? readChatTurns(body.searchHistory, 100).filter(turn => turn.role === "user")
      : undefined;
    // Só IDs: nomes, preços e status enviados pelo cliente nunca são fonte de verdade.
    const previousVehicleIds = Array.isArray(body.previousVehicleIds)
      ? [...new Set(body.previousVehicleIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100))].slice(0, 3)
      : [];
    const shownVehicleIds = Array.isArray(body.shownVehicleIds)
      ? [...new Set(body.shownVehicleIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100))].slice(0, 500)
      : [];
    let stock: ChatVehicleRecord[] = [];
    let soldStock: ChatSoldVehicle[] = [];
    let salesCount: number | undefined;
    try {
      [stock, soldStock, salesCount] = await Promise.all([
        deps.loadStock(),
        deps.loadSoldStock?.().catch(() => {
          console.error("[chat] histórico de vendidos indisponível");
          return [];
        }) ?? Promise.resolve([]),
        deps.loadSalesCount
          ? deps.loadSalesCount().catch(() => {
              console.error("[chat] total de vendidos indisponível");
              return 0;
            })
          : Promise.resolve(undefined),
      ]);
    } catch (error) {
      console.error("[chat] estoque:", error);
      return json(
        session,
        {
          reply: `Não consegui consultar o estoque agora. Você pode tentar novamente ou falar com um consultor no WhatsApp: ${CHAT_WHATSAPP_URL}`,
          code: "stock_unavailable",
          leadCreated: false,
          vehicles: [],
          stockHref: null,
        },
        503,
        { "Retry-After": "30" },
      );
    }

    const stream = wantsChatStream(request, body);
    const started = Date.now();
    const lifetime = new AbortController();
    const signal = AbortSignal.any([
      request.signal,
      lifetime.signal,
      AbortSignal.timeout(40_000),
    ]);

    if (!stream) {
      const result = await deps.runTurn({
        mensagem,
        historico,
        stock,
        soldStock,
        ...(salesCount !== undefined ? { salesCount } : {}),
        previousVehicleIds,
        shownVehicleIds,
        searchHistory,
        vehicleId,
        signal,
      });
      logChatTurn({
        ms: Date.now() - started,
        finishReason: result.meta?.finishReason,
        truncated: result.meta?.truncated,
        retried: result.meta?.retried,
        offScope: result.meta?.offScope,
        fipe: result.meta?.fipe,
        policy: result.meta?.policy,
        streamed: false,
        leadCreated: result.leadCreated,
        cards: result.vehicles.length,
        model: result.meta?.model,
        calls: result.meta?.calls,
      });
      return json(session, publicResult(result));
    }

    const encoder = new TextEncoder();
    let closed = false;
    const readable = new ReadableStream<Uint8Array>({
      cancel() {
        closed = true;
        lifetime.abort();
      },
      start(controller) {
        const send = (event: string, data: unknown) => {
          if (!closed && !request.signal.aborted) {
            controller.enqueue(encoder.encode(encodeSse(event, data)));
          }
        };
        void (async () => {
          try {
            let emitted = "";
            const result = await deps.runTurn({
              mensagem,
              historico,
              stock,
              soldStock,
              ...(salesCount !== undefined ? { salesCount } : {}),
              previousVehicleIds,
              shownVehicleIds,
              searchHistory,
              vehicleId,
              signal,
              onToken: (text) => {
                emitted += text;
                send("token", { text });
              },
            });
            logChatTurn({
              ms: Date.now() - started,
              finishReason: result.meta?.finishReason,
              truncated: result.meta?.truncated,
              retried: result.meta?.retried,
              offScope: result.meta?.offScope,
              fipe: result.meta?.fipe,
              policy: result.meta?.policy,
              streamed: true,
              leadCreated: result.leadCreated,
              cards: result.vehicles.length,
              model: result.meta?.model,
              calls: result.meta?.calls,
            });
            const catchUp = catchUpStreamText(emitted, result.reply);
            if (catchUp) send("token", { text: catchUp });
            send("done", publicResult(result));
          } catch (error) {
            if (!closed && !request.signal.aborted)
              console.error("[chat] stream:", error);
            send("error", {
              reply: CHAT_FALLBACK_REPLY,
              leadCreated: false,
              vehicles: [],
              stockHref: null,
            });
          } finally {
            if (!closed) {
              closed = true;
              controller.close();
            }
          }
        })();
      },
    });
    return sseResponse(session, readable);
  } catch (error) {
    console.error("[chat]", error);
    return json(
      session,
      {
        reply: CHAT_FALLBACK_REPLY,
        code: "chat_unavailable",
        leadCreated: false,
        vehicles: [],
        stockHref: null,
      },
      503,
      { "Retry-After": "30" },
    );
  }
}
