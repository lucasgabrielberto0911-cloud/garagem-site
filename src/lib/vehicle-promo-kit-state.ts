/**
 * Estado puro de prontidão, hidratação de fotos, precedência de seleção manual
 * e permissão de download do Kit de Divulgação.
 *
 * Isolado do React/DOM para garantir em testes unitários que:
 * - Feed e Capa podem ser baixados mesmo se o Story estiver aguardando lista de
 *   fotos, aguardando auto-detecção do painel ou bloqueado por erro de fonte;
 * - Story e ZIP ficam bloqueados durante `isWaitingForPhotoList`,
 *   `isWaitingForAutoDetail` e até a arte desenhada corresponder exatamente à
 *   combinação atual (veículo + foto principal + painel + selo + fonte);
 * - Escolha manual (`photoIdx` / `detailIdx`) tem precedência total sobre a
 *   auto-detecção;
 * - Veículo vendido não exibe selo "ACABOU DE CHEGAR" e pula a auto-detecção de
 *   painel (usa o cartão com logo por padrão, evitando sondagens desperdiçadas,
 *   mantendo escolha manual disponível);
 * - Falha ao buscar a lista de fotos (`!res.ok`, rede, JSON inválido, timeout)
 *   nunca marca como pronto calado: expõe alerta visível com retry e libera o
 *   Story degradado com a capa disponível + cartão com logo.
 */

import { isSoldOrAwaitingDelivery } from "@/lib/public-stock";
import {
  shouldFetchPromoVehiclePhotos,
  type PromoArtKind,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";
import {
  resolveDefaultPromoHook,
  resolvePromoBadgeFromLegacy,
  type PromoBadgePreset,
  type PromoHookPreset,
} from "@/lib/vehicle-promo-options";
import { shouldDefaultArrivalTag } from "@/lib/vehicle-promo-story-v2";
import { STORY_FONT_ERROR_MESSAGE } from "@/lib/vehicle-promo-story-fonts";
import { STORY_DETAIL_DEFAULT_FOCUS_Y } from "@/lib/vehicle-promo-story-analysis";

export type PromoDownloadTarget = PromoArtKind | "zip";

export type PromoVehiclePhotoItem = NonNullable<PromoVehicle["photos"]>[number];

export type HydratedPhotoListStatus = "idle" | "loading" | "ready" | "error";

export type HydratedPhotoListState = {
  vehicleId: string;
  status: HydratedPhotoListStatus;
  photos: PromoVehiclePhotoItem[] | null;
  errorMessage: string | null;
};

export type PromoModalSelectionOverrides = {
  vehicleId: string;
  photoIdx?: number;
  detailIdx?: number | null;
  arrivalTag?: boolean;
  badge?: PromoBadgePreset;
  hook?: PromoHookPreset;
};

export type PromoAutoDetailSelectionState = {
  key: string;
  index: number | null;
  focusY: number;
};

export type PromoPhotoListFetchResult =
  | { ok: true; photos: PromoVehiclePhotoItem[] }
  | { ok: false; errorMessage: string; aborted: boolean };

export type PromoNonStoryKeyInput = {
  vehicleId: string;
  photoIdx: number;
  badge?: PromoBadgePreset;
  hook?: PromoHookPreset;
};

export type PromoStoryKeyInput = {
  vehicleId: string;
  photoIdx: number;
  detailIdx: number | null;
  arrivalTag: boolean;
  badge?: PromoBadgePreset;
  hook?: PromoHookPreset;
  storyFontFamily: string;
};

export type PromoDownloadReadinessState = {
  open: boolean;
  busyAction: string | null;
  expectedNonStoryKey: string;
  readyNonStoryKey: string | null;
  expectedStoryKey: string;
  readyStoryKey: string | null;
  storyFontFamily: string;
  storyFontError: string | null;
  isWaitingForPhotoList?: boolean;
  isWaitingForAutoDetail?: boolean;
};

export type PromoDownloadDecision = {
  allowed: boolean;
  reason?: string;
};

export type PromoDownloadKeySnapshot = {
  expectedNonStoryKey: string;
  expectedStoryKey: string;
};

export type PromoDownloadLiveKeys = {
  readyNonStoryKey: string | null;
  readyStoryKey: string | null;
};

export type PromoDownloadAbortDecision = {
  abort: boolean;
  reason?: string;
};

export const PROMO_ART_LOADING_MESSAGE =
  "Aguarde a arte terminar de carregar antes de baixar.";

export const STORY_FONT_LOADING_MESSAGE = "Preparando o Story…";

export const STORY_PREPARING_MESSAGE = "Preparando Story…";

export const PROMO_PHOTO_LIST_ERROR_MESSAGE =
  "Não foi possível carregar todas as fotos do anúncio. Você pode gerar o Story com a capa disponível (cartão com a logo) ou tentar de novo.";

export const PROMO_DOWNLOAD_ABORTED_MESSAGE =
  "A seleção mudou durante o download. Aguarde a atualização e tente novamente.";

export const STORY_PHOTO_LIST_TIMEOUT_MS = 8_000;

const EMPTY_PROMO_PHOTOS: PromoVehiclePhotoItem[] = [];

/** Chave determinística para Feed e Capa (não depende de painel nem Archivo). */
export function buildPromoNonStoryRenderKey(
  input: PromoNonStoryKeyInput,
): string {
  const id = input.vehicleId.trim();
  if (!id) return "";
  const badgePart =
    input.badge && input.badge !== "none" ? `|badge:${input.badge}` : "";
  const hookPart =
    input.hook && input.hook !== "novidade" ? `|hook:${input.hook}` : "";
  return `${id}|photo:${input.photoIdx}${badgePart}${hookPart}`;
}

/** Chave determinística para o Story V2 (inclui veículo, foto, painel, selo, gancho e fonte). */
export function buildPromoStoryRenderKey(input: PromoStoryKeyInput): string {
  const id = input.vehicleId.trim();
  const font = input.storyFontFamily.trim();
  if (!id || !font) return "";
  const detail = input.detailIdx === null ? "none" : String(input.detailIdx);
  const resolvedBadge =
    input.badge ?? (input.arrivalTag ? "acabou_de_chegar" : "none");
  const tag = resolvedBadge !== "none" ? "1" : "0";
  const badgePart =
    resolvedBadge !== "none" && resolvedBadge !== "acabou_de_chegar"
      ? `|badge:${resolvedBadge}`
      : "";
  const hookPart =
    input.hook && input.hook !== "novidade" ? `|hook:${input.hook}` : "";
  return `${id}|photo:${input.photoIdx}|detail:${detail}|tag:${tag}${badgePart}${hookPart}|font:${font}`;
}

/**
 * Busca a lista completa de fotos do anúncio (`?list=1`) com timeout explícito
 * e validação estrita de resposta HTTP/JSON. Nunca converte falha em sucesso
 * silencioso.
 */
export async function fetchPromoPhotoList(params: {
  url: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<PromoPhotoListFetchResult> {
  const {
    url,
    fetchImpl = fetch,
    timeoutMs = STORY_PHOTO_LIST_TIMEOUT_MS,
    signal: parentSignal,
  } = params;

  if (!url.trim()) {
    return {
      ok: false,
      errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
      aborted: false,
    };
  }

  if (parentSignal?.aborted) {
    return {
      ok: false,
      errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
      aborted: true,
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
  };
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    if (!controller.signal.aborted) {
      controller.abort();
    }
  }, Math.max(1, timeoutMs));

  try {
    const res = await fetchImpl(url, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
        aborted: false,
      };
    }

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return {
        ok: false,
        errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
        aborted: false,
      };
    }

    if (
      !data ||
      typeof data !== "object" ||
      !Array.isArray((data as { photos?: unknown }).photos)
    ) {
      return {
        ok: false,
        errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
        aborted: false,
      };
    }

    const validPhotos = (data as { photos: unknown[] }).photos.filter(
      (item): item is PromoVehiclePhotoItem =>
        Boolean(
          item &&
            typeof item === "object" &&
            typeof (item as PromoVehiclePhotoItem).url === "string" &&
            (item as PromoVehiclePhotoItem).url.trim(),
        ),
    );

    return { ok: true, photos: validPhotos };
  } catch {
    const abortedByCaller = Boolean(parentSignal?.aborted && !timedOut);
    return {
      ok: false,
      errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
      aborted: abortedByCaller,
    };
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}

export type ResolvePromoKitModalStateInput = {
  open: boolean;
  vehicle: PromoVehicle | null;
  photoListState: HydratedPhotoListState;
  overrides: PromoModalSelectionOverrides;
  autoDetailState: PromoAutoDetailSelectionState;
  storyFontFamily: string;
  storyFontError: string | null;
  busyAction: string | null;
  readyNonStoryKey: string | null;
  readyStoryKey: string | null;
  now?: Date;
};

export type ResolvedPromoKitModalState = {
  vehicleKey: string;
  isSold: boolean;
  needsPhotoHydration: boolean;
  isWaitingForPhotoList: boolean;
  photoListError: string | null;
  effectivePhotos: PromoVehiclePhotoItem[];
  photoCount: number;
  activePhotoIdx: number;
  hasManualDetailOverride: boolean;
  autoDetailKey: string;
  hasAutoDetailResult: boolean;
  shouldRunAutoDetail: boolean;
  isWaitingForAutoDetail: boolean;
  activeDetailIdx: number | null;
  activeDetailFocusY: number;
  arrivalTagEnabled: boolean;
  activeBadge: PromoBadgePreset;
  activeHook: PromoHookPreset;
  expectedNonStoryKey: string;
  expectedStoryKey: string;
  isStoryPreparing: boolean;
  readinessState: PromoDownloadReadinessState;
};

/**
 * Deriva todo o estado do modal do Kit de Divulgação de forma pura e
 * determinística (usada diretamente por `VehiclePromoKitModal` e coberta por
 * testes unitários).
 *
 * Decisões documentadas:
 * - Escolha manual (`overrides.photoIdx` / `overrides.detailIdx`) sempre tem
 *   precedência sobre a auto-detecção.
 * - Veículo vendido ou aguardando entrega (`isSoldOrAwaitingDelivery`) pula a
 *   auto-detecção de painel para evitar sondagens de rede desnecessárias e usa
 *   o cartão com a logo por padrão (`activeDetailIdx = null`), mantendo a
 *   escolha manual liberada.
 * - Em falha da hidratação (`status === "error"`), não fica preso em espera:
 *   mantém `photoListError` visível para retry e permite gerar o Story com a
 *   capa disponível + cartão com logo.
 */
export function resolvePromoKitModalState(
  input: ResolvePromoKitModalStateInput,
): ResolvedPromoKitModalState {
  const {
    open,
    vehicle,
    photoListState,
    overrides,
    autoDetailState,
    storyFontFamily,
    storyFontError,
    busyAction,
    readyNonStoryKey,
    readyStoryKey,
    now,
  } = input;

  const vehicleKey = vehicle?.id ?? "";
  const isSold = isSoldOrAwaitingDelivery(vehicle?.status);
  const needsPhotoHydration = Boolean(
    open && vehicle && shouldFetchPromoVehiclePhotos(vehicle),
  );

  const isCurrentPhotoList = photoListState.vehicleId === vehicleKey;
  const hasHydratedPhotos =
    isCurrentPhotoList && photoListState.status === "ready";
  const photoListFailed =
    isCurrentPhotoList && photoListState.status === "error";
  const photoListError = photoListFailed
    ? photoListState.errorMessage || PROMO_PHOTO_LIST_ERROR_MESSAGE
    : null;

  const isWaitingForPhotoList =
    needsPhotoHydration && !hasHydratedPhotos && !photoListFailed;

  const effectivePhotos =
    isCurrentPhotoList &&
    photoListState.status === "ready" &&
    photoListState.photos &&
    photoListState.photos.length > 0
      ? photoListState.photos
      : (vehicle?.photos ?? EMPTY_PROMO_PHOTOS);
  const photoCount = effectivePhotos.length;

  const activeOverrides =
    overrides.vehicleId === vehicleKey ? overrides : undefined;

  const rawPhotoIdx = activeOverrides?.photoIdx ?? 0;
  const activePhotoIdx =
    photoCount > 0 ? Math.max(0, Math.min(rawPhotoIdx, photoCount - 1)) : 0;

  const hasManualDetailOverride = activeOverrides?.detailIdx !== undefined;
  const autoDetailKey = `${vehicleKey}|main:${activePhotoIdx}|count:${photoCount}`;
  const hasAutoDetailResult = autoDetailState.key === autoDetailKey;

  // Veículo vendido/aguardando entrega pula a auto-detecção de painel (usa cartão com logo por padrão;
  // o usuário ainda pode escolher manualmente qualquer foto no seletor).
  const shouldRunAutoDetail = Boolean(
    open &&
      vehicle &&
      !isSold &&
      !isWaitingForPhotoList &&
      photoCount > 1 &&
      !hasManualDetailOverride,
  );
  const isWaitingForAutoDetail = shouldRunAutoDetail && !hasAutoDetailResult;

  const rawDetailIdx = hasManualDetailOverride
    ? (activeOverrides?.detailIdx ?? null)
    : !isSold && hasAutoDetailResult
      ? autoDetailState.index
      : null;

  // Nunca duplica a foto principal no painel; fora do intervalo vira cartão com logo (null)
  const activeDetailIdx =
    rawDetailIdx !== null &&
    photoCount > 1 &&
    rawDetailIdx >= 0 &&
    rawDetailIdx < photoCount &&
    rawDetailIdx !== activePhotoIdx
      ? rawDetailIdx
      : null;

  const activeDetailFocusY = hasManualDetailOverride
    ? STORY_DETAIL_DEFAULT_FOCUS_Y
    : !isSold && hasAutoDetailResult && activeDetailIdx !== null
      ? autoDetailState.focusY
      : STORY_DETAIL_DEFAULT_FOCUS_Y;

  const defaultArrivalTag = shouldDefaultArrivalTag(vehicle, now);
  const activeHook: PromoHookPreset = isSold
    ? "entregue"
    : (activeOverrides?.hook ?? resolveDefaultPromoHook(isSold));
  const activeBadge: PromoBadgePreset =
    isSold || activeHook === "entregue"
      ? "none"
      : resolvePromoBadgeFromLegacy(
          activeOverrides?.badge,
          activeOverrides?.arrivalTag,
          defaultArrivalTag,
          isSold,
        );
  const arrivalTagEnabled = activeBadge !== "none";

  const expectedNonStoryKey = buildPromoNonStoryRenderKey({
    vehicleId: vehicleKey,
    photoIdx: activePhotoIdx,
    badge: activeBadge,
    hook: activeHook,
  });
  const expectedStoryKey =
    isWaitingForPhotoList || isWaitingForAutoDetail
      ? ""
      : buildPromoStoryRenderKey({
          vehicleId: vehicleKey,
          photoIdx: activePhotoIdx,
          detailIdx: activeDetailIdx,
          arrivalTag: arrivalTagEnabled,
          badge: activeBadge,
          hook: activeHook,
          storyFontFamily,
        });

  const isStoryPreparing = Boolean(
    open &&
      vehicle &&
      storyFontError === null &&
      (isWaitingForPhotoList ||
        isWaitingForAutoDetail ||
        expectedStoryKey === "" ||
        readyStoryKey !== expectedStoryKey),
  );

  const readinessState: PromoDownloadReadinessState = {
    open,
    busyAction,
    expectedNonStoryKey,
    readyNonStoryKey,
    expectedStoryKey,
    readyStoryKey,
    storyFontFamily,
    storyFontError,
    isWaitingForPhotoList,
    isWaitingForAutoDetail,
  };

  return {
    vehicleKey,
    isSold,
    needsPhotoHydration,
    isWaitingForPhotoList,
    photoListError,
    effectivePhotos,
    photoCount,
    activePhotoIdx,
    hasManualDetailOverride,
    autoDetailKey,
    hasAutoDetailResult,
    shouldRunAutoDetail,
    isWaitingForAutoDetail,
    activeDetailIdx,
    activeDetailFocusY,
    arrivalTagEnabled,
    activeBadge,
    activeHook,
    expectedNonStoryKey,
    expectedStoryKey,
    isStoryPreparing,
    readinessState,
  };
}

/**
 * Decide se o botão/handler de download pode gerar e baixar a arte solicitada.
 * - Feed e Capa exigem apenas que `readyNonStoryKey === expectedNonStoryKey`
 *   (completamente independentes da hidratação de fotos, auto-detecção e fonte do Story).
 * - Story exige não estar aguardando lista/auto-detecção, fonte válida (sem erro)
 *   e `readyStoryKey === expectedStoryKey`.
 * - ZIP exige Feed/Capa prontos E Story pronto.
 */
export function canDownloadPromoArt(
  target: PromoDownloadTarget,
  state: PromoDownloadReadinessState,
): PromoDownloadDecision {
  if (!state.open) {
    return { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }
  if (state.busyAction !== null) {
    return { allowed: false, reason: "Aguarde a ação atual terminar." };
  }

  const nonStoryReady =
    state.expectedNonStoryKey !== "" &&
    state.readyNonStoryKey === state.expectedNonStoryKey;

  if (target === "feed" || target === "cover") {
    return nonStoryReady
      ? { allowed: true }
      : { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }

  const waitingForStoryPrep = Boolean(
    state.isWaitingForPhotoList || state.isWaitingForAutoDetail,
  );
  const storyReady =
    !waitingForStoryPrep &&
    state.storyFontError === null &&
    state.storyFontFamily.trim() !== "" &&
    state.expectedStoryKey !== "" &&
    state.readyStoryKey === state.expectedStoryKey;

  if (target === "story") {
    if (state.storyFontError !== null) {
      return {
        allowed: false,
        reason: state.storyFontError.trim() || STORY_FONT_ERROR_MESSAGE,
      };
    }
    if (waitingForStoryPrep) {
      return { allowed: false, reason: STORY_PREPARING_MESSAGE };
    }
    if (!state.storyFontFamily.trim()) {
      return { allowed: false, reason: STORY_FONT_LOADING_MESSAGE };
    }
    return storyReady
      ? { allowed: true }
      : { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }

  // target === "zip"
  if (state.storyFontError !== null) {
    return {
      allowed: false,
      reason: state.storyFontError.trim() || STORY_FONT_ERROR_MESSAGE,
    };
  }
  if (!nonStoryReady) {
    return { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }
  if (waitingForStoryPrep) {
    return { allowed: false, reason: STORY_PREPARING_MESSAGE };
  }
  if (!state.storyFontFamily.trim()) {
    return { allowed: false, reason: STORY_FONT_LOADING_MESSAGE };
  }
  if (!storyReady) {
    return { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }
  return { allowed: true };
}

/**
 * Revalida após cada `await` durante um download (revalidação de fonte,
 * geração de PNG/bytes) se as chaves prontas continuam idênticas às chaves
 * capturadas no início do download.
 *
 * Se o veículo, a foto, o painel, o selo ou a fonte mudou (ou o modal fechou),
 * aborta com aviso para nunca baixar uma arte em branco ou divergente.
 */
export function shouldAbortPromoDownload(
  target: PromoDownloadTarget,
  captured: PromoDownloadKeySnapshot,
  live: PromoDownloadLiveKeys,
): PromoDownloadAbortDecision {
  const nonStoryMatches =
    captured.expectedNonStoryKey !== "" &&
    live.readyNonStoryKey === captured.expectedNonStoryKey;
  const storyMatches =
    captured.expectedStoryKey !== "" &&
    live.readyStoryKey === captured.expectedStoryKey;

  if (target === "feed" || target === "cover") {
    return nonStoryMatches
      ? { abort: false }
      : { abort: true, reason: PROMO_DOWNLOAD_ABORTED_MESSAGE };
  }

  if (target === "story") {
    return storyMatches
      ? { abort: false }
      : { abort: true, reason: PROMO_DOWNLOAD_ABORTED_MESSAGE };
  }

  // target === "zip"
  return nonStoryMatches && storyMatches
    ? { abort: false }
    : { abort: true, reason: PROMO_DOWNLOAD_ABORTED_MESSAGE };
}
