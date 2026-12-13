/**
 * Estado puro de prontidão e permissão de download do Kit de Divulgação.
 *
 * Isolado do React/DOM para garantir em testes unitários que:
 * - Feed e Capa podem ser baixados mesmo se o Story estiver carregando ou
 *   bloqueado por erro de fonte;
 * - Story e ZIP ficam bloqueados até a arte desenhada corresponder exatamente
 *   à combinação atual (veículo + foto principal + painel + selo + fonte);
 * - Trocar de veículo ou seleção invalida imediatamente o download até o novo
 *   desenho terminar.
 */

import type { PromoArtKind } from "@/lib/vehicle-promo-kit";
import { STORY_FONT_ERROR_MESSAGE } from "@/lib/vehicle-promo-story-fonts";

export type PromoDownloadTarget = PromoArtKind | "zip";

export type PromoNonStoryKeyInput = {
  vehicleId: string;
  photoIdx: number;
};

export type PromoStoryKeyInput = {
  vehicleId: string;
  photoIdx: number;
  detailIdx: number | null;
  arrivalTag: boolean;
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

export const PROMO_DOWNLOAD_ABORTED_MESSAGE =
  "A seleção mudou durante o download. Aguarde a atualização e tente novamente.";

/** Chave determinística para Feed e Capa (não depende de painel, selo nem Archivo). */
export function buildPromoNonStoryRenderKey(
  input: PromoNonStoryKeyInput,
): string {
  const id = input.vehicleId.trim();
  if (!id) return "";
  return `${id}|photo:${input.photoIdx}`;
}

/** Chave determinística para o Story V2 (inclui veículo, foto, painel, selo e fonte). */
export function buildPromoStoryRenderKey(input: PromoStoryKeyInput): string {
  const id = input.vehicleId.trim();
  const font = input.storyFontFamily.trim();
  if (!id || !font) return "";
  const detail = input.detailIdx === null ? "none" : String(input.detailIdx);
  const tag = input.arrivalTag ? "1" : "0";
  return `${id}|photo:${input.photoIdx}|detail:${detail}|tag:${tag}|font:${font}`;
}

/**
 * Decide se o botão/handler de download pode gerar e baixar a arte solicitada.
 * - Feed e Capa exigem apenas que `readyNonStoryKey === expectedNonStoryKey`.
 * - Story exige fonte válida (sem erro) e `readyStoryKey === expectedStoryKey`.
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

  const storyReady =
    state.storyFontError === null &&
    state.storyFontFamily.trim() !== "" &&
    state.expectedStoryKey !== "" &&
    state.readyStoryKey === state.expectedStoryKey;

  if (target === "feed" || target === "cover") {
    return nonStoryReady
      ? { allowed: true }
      : { allowed: false, reason: PROMO_ART_LOADING_MESSAGE };
  }

  if (target === "story") {
    if (state.storyFontError !== null) {
      return {
        allowed: false,
        reason: state.storyFontError.trim() || STORY_FONT_ERROR_MESSAGE,
      };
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
