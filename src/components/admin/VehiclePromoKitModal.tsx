"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isAwaitingDeliveryStatus } from "@/lib/public-stock";
import {
  PROMO_ART_ORDER,
  PROMO_ART_SPECS,
  PROMO_BADGE_OPTIONS,
  PROMO_HOOK_OPTIONS,
  PROMO_LOGO_SRC,
  buildInstagramPromo,
  buildMarketplacePromo,
  buildPromoFileName,
  buildPromoZipFileName,
  buildWhatsAppPromo,
  buildZipArchive,
  renderPromoArt,
  resolvePromoDetailProbeSrc,
  resolvePromoPhotoListUrl,
  resolvePromoPhotoSrc,
  resolvePromoThumbnailSrc,
  sanitizePromoText,
  type PromoArtKind,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";
import {
  CAROUSEL_SLIDE_HEIGHT,
  CAROUSEL_SLIDE_WIDTH,
  MAX_CAROUSEL_EXTRA_PHOTOS,
  buildCarouselSlideFileName,
  buildCarouselZipFileName,
  normalizeCarouselPhotoIndices,
  renderCarouselCoverSlide,
  renderCarouselCtaSlide,
  renderCarouselPhotoSlide,
  resolveDefaultCarouselPhotoIndices,
} from "@/lib/vehicle-promo-carousel";
import { sharePromoFile } from "@/lib/vehicle-promo-share";
import type { NormalizedCarBox } from "@/lib/vehicle-promo-story-v2";
import {
  STORY_DETAIL_DEFAULT_FOCUS_Y,
  STORY_DETAIL_PROBE_CONCURRENCY,
  STORY_DETAIL_PROBE_TIMEOUT_MS,
  STORY_DETAIL_TOTAL_TIMEOUT_MS,
  analyzeStoryHeroCarBox,
  pickBestStoryDetailPhoto,
  resolveDetailProbeIndices,
  runBoundedDetailProbes,
} from "@/lib/vehicle-promo-story-analysis";
import {
  STORY_FONT_ERROR_MESSAGE,
  ensureStoryV2FontLoaded,
  resolveStoryFontFamilyFromDom,
} from "@/lib/vehicle-promo-story-fonts";
import {
  PROMO_ART_LOADING_MESSAGE,
  PROMO_DOWNLOAD_ABORTED_MESSAGE,
  STORY_PHOTO_LIST_TIMEOUT_MS,
  STORY_PREPARING_MESSAGE,
  buildPromoStoryRenderKey,
  canDownloadPromoArt,
  fetchPromoPhotoList,
  resolvePromoKitModalState,
  shouldAbortPromoDownload,
  type HydratedPhotoListState,
  type PromoAutoDetailSelectionState,
  type PromoDownloadKeySnapshot,
  type PromoDownloadReadinessState,
  type PromoDownloadTarget,
  type PromoModalSelectionOverrides,
} from "@/lib/vehicle-promo-kit-state";
import { IconCopy } from "@/components/admin/icons";

let barlowFontLoadPromise: Promise<void> | null = null;

function ensurePromoCanvasFonts(): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve();
  }
  if (!barlowFontLoadPromise) {
    barlowFontLoadPromise = (async () => {
      try {
        if (typeof FontFace !== "undefined" && document.fonts) {
          const face = new FontFace(
            "Barlow Condensed",
            "url(/fonts/BarlowCondensed-ExtraBoldItalic.ttf)",
            { style: "italic", weight: "800" },
          );
          const loaded = await face.load();
          document.fonts.add(loaded);
        }
        await document.fonts?.ready;
      } catch {
        // Segue com fallback seguro para Feed/Capa se a Barlow falhar
      }
    })();
  }
  return barlowFontLoadPromise;
}

const IMAGE_RENDER_TIMEOUT_MS = 10_000;

function loadSameOriginImage(
  src: string,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<HTMLImageElement | undefined> {
  if (!src || typeof Image === "undefined" || options?.signal?.aborted) {
    return Promise.resolve(undefined);
  }
  const timeoutMs = options?.timeoutMs ?? IMAGE_RENDER_TIMEOUT_MS;
  const signal = options?.signal;

  return new Promise((resolve) => {
    let settled = false;
    let img: HTMLImageElement | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener("abort", onAbort);
      if (img) {
        img.onload = null;
        img.onerror = null;
      }
    };

    const finish = (result: HTMLImageElement | undefined, abortLoad = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (abortLoad && img) {
        try {
          img.src = "";
        } catch {
          // Ignora em ambientes que recusam limpar src
        }
      }
      resolve(result);
    };

    const onAbort = () => finish(undefined, true);

    try {
      img = new Image();
      img.onload = () => finish(img ?? undefined, false);
      img.onerror = () => finish(undefined, false);
      signal?.addEventListener("abort", onAbort, { once: true });
      if (timeoutMs > 0) {
        timer = setTimeout(() => finish(undefined, true), timeoutMs);
      }
      img.src = src;
    } catch {
      finish(undefined, false);
    }
  });
}

function clearCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

type PromoTextChannel = "instagram" | "whatsapp" | "olx";

type LightboxState = {
  title: string;
  fileName: string;
  dataUrl: string;
  kind?: PromoArtKind;
  slideIndex?: number;
};

const MAX_SELECTABLE_PHOTOS = 10;
const STORY_REDRAW_DEBOUNCE_MS = 50;
const MAX_LOCAL_CACHE_ENTRIES = 40;

const INITIAL_PHOTO_LIST_STATE: HydratedPhotoListState = {
  vehicleId: "",
  status: "idle",
  photos: null,
  errorMessage: null,
};

const INITIAL_AUTO_DETAIL_STATE: PromoAutoDetailSelectionState = {
  key: "",
  index: null,
  focusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
};

export function VehiclePromoKitModal({
  vehicle,
  open,
  onClose,
}: {
  vehicle: PromoVehicle | null;
  open: boolean;
  onClose: () => void;
}) {
  const [overrides, setOverrides] = useState<PromoModalSelectionOverrides>({
    vehicleId: "",
  });
  const [photoListState, setPhotoListState] = useState<HydratedPhotoListState>(
    INITIAL_PHOTO_LIST_STATE,
  );
  const [photoListRetryNonce, setPhotoListRetryNonce] = useState(0);
  const [autoDetailState, setAutoDetailState] =
    useState<PromoAutoDetailSelectionState>(INITIAL_AUTO_DETAIL_STATE);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [storyFontError, setStoryFontError] = useState<string | null>(null);
  const [storyFontFamily, setStoryFontFamily] = useState<string>("");
  const [readyNonStoryKey, setReadyNonStoryKey] = useState<string | null>(null);
  const [readyStoryKey, setReadyStoryKey] = useState<string | null>(null);
  const [textOverrides, setTextOverrides] = useState<Record<string, string>>(
    {},
  );
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [carouselEnabled, setCarouselEnabled] = useState(false);
  const [includeCarouselInZip, setIncludeCarouselInZip] = useState(false);
  const [carouselSelectionOverride, setCarouselSelectionOverride] = useState<{
    key: string;
    indices: number[];
  } | null>(null);
  const [carouselReady, setCarouselReady] = useState(false);

  const feedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const storyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const coverCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const carouselCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);

  // Refs síncronas evitam corrida de clique antes de um re-render concluir
  const readyNonStoryKeyRef = useRef<string | null>(null);
  const readyStoryKeyRef = useRef<string | null>(null);
  const storyFontFamilyRef = useRef<string>("");

  // Caches locais por URL para evitar re-sondagem e reprocessamento ao alternar opções
  const carBoxCacheRef = useRef<Map<string, NormalizedCarBox | null>>(new Map());
  const probeImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (lightbox) {
          setLightbox(null);
          return;
        }
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, lightbox]);

  const modalState = resolvePromoKitModalState({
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
  });

  const {
    vehicleKey,
    isSold,
    needsPhotoHydration,
    isWaitingForPhotoList,
    photoListError,
    effectivePhotos,
    photoCount,
    activePhotoIdx,
    autoDetailKey,
    shouldRunAutoDetail,
    isWaitingForAutoDetail,
    activeDetailIdx,
    activeDetailFocusY,
    arrivalTagEnabled,
    activeBadge,
    activeHook,
    expectedNonStoryKey,
    isStoryPreparing,
    readinessState,
  } = modalState;

  const carouselSelectionKey = `${vehicleKey}|main:${activePhotoIdx}|count:${photoCount}`;
  const defaultCarouselIndices = resolveDefaultCarouselPhotoIndices(
    photoCount,
    activePhotoIdx,
    MAX_CAROUSEL_EXTRA_PHOTOS,
  );
  const activeCarouselIndices =
    carouselSelectionOverride?.key === carouselSelectionKey
      ? normalizeCarouselPhotoIndices(
          carouselSelectionOverride.indices,
          photoCount,
          MAX_CAROUSEL_EXTRA_PHOTOS,
        )
      : defaultCarouselIndices;
  const activeCarouselIndicesKey = activeCarouselIndices.join(",");
  const carouselTotalSlides = activeCarouselIndices.length + 2;

  // Hidrata a lista completa de fotos quando o modal abre pela tabela (/admin/veiculos),
  // cuja query de listagem traz apenas a foto de capa (take: 1).
  useEffect(() => {
    if (!open || !vehicleKey || !needsPhotoHydration) return;

    const listUrl = resolvePromoPhotoListUrl(vehicleKey);
    if (!listUrl) return;

    const controller = new AbortController();
    let cancelled = false;
    setPhotoListState({
      vehicleId: vehicleKey,
      status: "loading",
      photos: null,
      errorMessage: null,
    });

    async function hydratePhotos() {
      const result = await fetchPromoPhotoList({
        url: listUrl,
        timeoutMs: STORY_PHOTO_LIST_TIMEOUT_MS,
        signal: controller.signal,
      });
      if (cancelled) return;

      if (result.ok) {
        setPhotoListState({
          vehicleId: vehicleKey,
          status: "ready",
          photos: result.photos.length > 0 ? result.photos : null,
          errorMessage: null,
        });
        return;
      }

      if (result.aborted) return;
      setPhotoListState({
        vehicleId: vehicleKey,
        status: "error",
        photos: null,
        errorMessage: result.errorMessage,
      });
    }

    void hydratePhotos();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, vehicleKey, needsPhotoHydration, photoListRetryNonce]);

  // Escolha local automática da melhor foto de painel (interior)
  useEffect(() => {
    if (!shouldRunAutoDetail || !vehicle || !isWaitingForAutoDetail) {
      return;
    }

    const currentVehicle: PromoVehicle = {
      ...vehicle,
      photos: effectivePhotos,
    };
    const probeIndices = resolveDetailProbeIndices(photoCount, activePhotoIdx);
    const targetKey = autoDetailKey;
    const controller = new AbortController();
    let cancelled = false;

    const loadCachedProbe = async (
      src: string,
      signal: AbortSignal,
    ): Promise<HTMLImageElement | undefined> => {
      if (!src) return undefined;
      const cached = probeImageCacheRef.current.get(src);
      if (cached && cached.complete && cached.naturalWidth > 0) {
        return cached;
      }
      const loaded = await loadSameOriginImage(src, {
        timeoutMs: STORY_DETAIL_PROBE_TIMEOUT_MS,
        signal,
      });
      if (loaded && loaded.naturalWidth > 0) {
        if (probeImageCacheRef.current.size >= MAX_LOCAL_CACHE_ENTRIES) {
          probeImageCacheRef.current.clear();
        }
        probeImageCacheRef.current.set(src, loaded);
      }
      return loaded;
    };

    async function detectBestDetail() {
      try {
        const probeTasks = [
          {
            kind: "main" as const,
            index: activePhotoIdx,
            src: resolvePromoDetailProbeSrc(currentVehicle, activePhotoIdx),
          },
          ...probeIndices.map((idx) => ({
            kind: "candidate" as const,
            index: idx,
            src: resolvePromoDetailProbeSrc(currentVehicle, idx),
          })),
        ];

        const { results } = await runBoundedDetailProbes({
          items: probeTasks,
          load: (task, signal) => loadCachedProbe(task.src, signal),
          perItemTimeoutMs: STORY_DETAIL_PROBE_TIMEOUT_MS,
          totalTimeoutMs: STORY_DETAIL_TOTAL_TIMEOUT_MS,
          concurrency: STORY_DETAIL_PROBE_CONCURRENCY,
          signal: controller.signal,
        });
        if (cancelled) return;

        const mainImg = results[0];
        const candidates = probeIndices.map((idx, pos) => ({
          index: idx,
          img: results[pos + 1],
        }));

        const picked = pickBestStoryDetailPhoto({
          mainImg,
          candidates,
          totalCount: photoCount,
          mainPhotoIndex: activePhotoIdx,
        });

        setAutoDetailState({
          key: targetKey,
          index: picked.index,
          focusY: picked.focusY,
        });
      } catch {
        if (cancelled) return;
        setAutoDetailState({
          key: targetKey,
          index: null,
          focusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
        });
      }
    }

    void detectBestDetail();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    shouldRunAutoDetail,
    isWaitingForAutoDetail,
    vehicle,
    effectivePhotos,
    photoCount,
    activePhotoIdx,
    autoDetailKey,
  ]);

  // Limpa tudo ao fechar o modal para nunca manter arte antiga em memória
  useEffect(() => {
    if (open) return;
    clearCanvas(feedCanvasRef.current);
    clearCanvas(storyCanvasRef.current);
    clearCanvas(coverCanvasRef.current);
    carouselCanvasRefs.current.forEach((canvas) => clearCanvas(canvas));
    readyNonStoryKeyRef.current = null;
    readyStoryKeyRef.current = null;
    setReadyNonStoryKey(null);
    setReadyStoryKey(null);
    setPhotoListState(INITIAL_PHOTO_LIST_STATE);
    setAutoDetailState(INITIAL_AUTO_DETAIL_STATE);
    setErrorMessage(null);
    setStoryFontError(null);
    setLightbox(null);
    setCarouselReady(false);
    setCarouselEnabled(false);
    setIncludeCarouselInZip(false);
    setCarouselSelectionOverride(null);
    setTextOverrides({});
  }, [open]);

  // Caminho 1 (independente): Feed V2 e Capa V2
  useEffect(() => {
    if (!open || !vehicle) return;
    const currentVehicle: PromoVehicle = {
      ...vehicle,
      photos: effectivePhotos,
    };
    const targetKey = expectedNonStoryKey;
    const controller = new AbortController();
    let cancelled = false;

    async function drawFeedAndCover() {
      try {
        const photoSrc = resolvePromoPhotoSrc(currentVehicle, activePhotoIdx);
        const [, photoResult, logoResult] = await Promise.allSettled([
          ensurePromoCanvasFonts(),
          loadSameOriginImage(photoSrc, {
            timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
            signal: controller.signal,
          }),
          loadSameOriginImage(PROMO_LOGO_SRC, {
            timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
            signal: controller.signal,
          }),
        ]);
        if (cancelled) return;

        const photoImg =
          photoResult.status === "fulfilled" ? photoResult.value : undefined;
        const logoImg =
          logoResult.status === "fulfilled" ? logoResult.value : undefined;

        const nonStoryRefs: Array<
          [Exclude<PromoArtKind, "story">, HTMLCanvasElement | null]
        > = [
          ["feed", feedCanvasRef.current],
          ["cover", coverCanvasRef.current],
        ];
        for (const [kind, canvas] of nonStoryRefs) {
          if (!canvas) continue;
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          renderPromoArt(ctx, currentVehicle, kind, {
            photoImg: photoImg ?? null,
            logoImg: logoImg ?? null,
            badge: activeBadge,
            hook: activeHook,
          });
        }

        readyNonStoryKeyRef.current = targetKey;
        setReadyNonStoryKey(targetKey);
      } catch {
        if (cancelled) return;
        clearCanvas(feedCanvasRef.current);
        clearCanvas(coverCanvasRef.current);
        readyNonStoryKeyRef.current = null;
        setReadyNonStoryKey(null);
        setErrorMessage(
          "Não foi possível gerar Feed e Capa agora. Tente trocar a foto ou reabrir o kit.",
        );
      }
    }

    void drawFeedAndCover();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    open,
    vehicle,
    effectivePhotos,
    activePhotoIdx,
    activeBadge,
    activeHook,
    expectedNonStoryKey,
  ]);

  // Caminho 2 (independente): Story V2 (preservado #668, com selo configurável)
  useEffect(() => {
    if (!open || !vehicle) return;

    clearCanvas(storyCanvasRef.current);
    readyStoryKeyRef.current = null;
    setReadyStoryKey(null);

    if (isWaitingForPhotoList || isWaitingForAutoDetail) {
      return;
    }

    const currentVehicle: PromoVehicle = {
      ...vehicle,
      photos: effectivePhotos,
    };
    const currentVehicleId = vehicleKey;
    const focusY = activeDetailFocusY;
    const controller = new AbortController();
    let cancelled = false;
    let rafId = 0;

    async function drawStory() {
      try {
        const photoSrc = resolvePromoPhotoSrc(currentVehicle, activePhotoIdx);
        const detailSrc =
          activeDetailIdx !== null
            ? resolvePromoPhotoSrc(currentVehicle, activeDetailIdx)
            : "";
        const storyFamilyFromDom = resolveStoryFontFamilyFromDom();

        const [fontResult, photoResult, detailResult, logoResult] =
          await Promise.allSettled([
            ensureStoryV2FontLoaded(storyFamilyFromDom),
            loadSameOriginImage(photoSrc, {
              timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
              signal: controller.signal,
            }),
            detailSrc
              ? loadSameOriginImage(detailSrc, {
                  timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
                  signal: controller.signal,
                })
              : Promise.resolve(undefined),
            loadSameOriginImage(PROMO_LOGO_SRC, {
              timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
              signal: controller.signal,
            }),
          ]);
        if (cancelled) return;

        const storyCanvas = storyCanvasRef.current;
        if (!storyCanvas) return;
        const storyCtx = storyCanvas.getContext("2d");
        if (!storyCtx) return;

        const fontLoaded =
          fontResult.status === "fulfilled"
            ? fontResult.value
            : { ok: false, family: "", attempts: 2 };

        if (!fontLoaded.ok || !fontLoaded.family) {
          clearCanvas(storyCanvas);
          storyFontFamilyRef.current = "";
          readyStoryKeyRef.current = null;
          setStoryFontFamily("");
          setReadyStoryKey(null);
          setStoryFontError(STORY_FONT_ERROR_MESSAGE);
          return;
        }

        const photoImg =
          photoResult.status === "fulfilled" ? photoResult.value : undefined;
        const detailImg =
          detailResult.status === "fulfilled" ? detailResult.value : undefined;
        const logoImg =
          logoResult.status === "fulfilled" ? logoResult.value : undefined;

        let estimatedCarBox: NormalizedCarBox | null = null;
        if (photoImg) {
          if (photoSrc && carBoxCacheRef.current.has(photoSrc)) {
            estimatedCarBox = carBoxCacheRef.current.get(photoSrc) ?? null;
          } else {
            estimatedCarBox = analyzeStoryHeroCarBox(photoImg);
            if (photoSrc) {
              if (carBoxCacheRef.current.size >= MAX_LOCAL_CACHE_ENTRIES) {
                carBoxCacheRef.current.clear();
              }
              carBoxCacheRef.current.set(photoSrc, estimatedCarBox);
            }
          }
        }

        renderPromoArt(storyCtx, currentVehicle, "story", {
          photoImg: photoImg ?? null,
          logoImg: logoImg ?? null,
          detailImg: detailImg ?? null,
          detailFocus: [0.5, focusY],
          carBox: estimatedCarBox,
          arrivalTag: arrivalTagEnabled,
          badge: activeBadge,
          hook: activeHook,
          storyFontFamily: fontLoaded.family,
        });

        const completedKey = buildPromoStoryRenderKey({
          vehicleId: currentVehicleId,
          photoIdx: activePhotoIdx,
          detailIdx: activeDetailIdx,
          arrivalTag: arrivalTagEnabled,
          badge: activeBadge,
          hook: activeHook,
          storyFontFamily: fontLoaded.family,
        });

        storyFontFamilyRef.current = fontLoaded.family;
        readyStoryKeyRef.current = completedKey;
        setStoryFontError(null);
        setStoryFontFamily(fontLoaded.family);
        setReadyStoryKey(completedKey);
      } catch {
        if (cancelled) return;
        clearCanvas(storyCanvasRef.current);
        readyStoryKeyRef.current = null;
        setReadyStoryKey(null);
        setErrorMessage(
          "Não foi possível gerar o Story agora. Tente novamente.",
        );
      }
    }

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) {
          void drawStory();
        }
      });
    }, STORY_REDRAW_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    open,
    vehicle,
    effectivePhotos,
    vehicleKey,
    activePhotoIdx,
    activeDetailIdx,
    activeDetailFocusY,
    arrivalTagEnabled,
    activeBadge,
    activeHook,
    isWaitingForPhotoList,
    isWaitingForAutoDetail,
  ]);

  // Caminho 3 (opcional): slides do Carrossel 4:5 (Capa V2 + até 4 fotos + CTA)
  useEffect(() => {
    if (!open || !vehicle || !carouselEnabled) {
      setCarouselReady(false);
      return;
    }

    const currentVehicle: PromoVehicle = {
      ...vehicle,
      photos: effectivePhotos,
    };
    const extraIndices = activeCarouselIndicesKey
      ? activeCarouselIndicesKey.split(",").map(Number)
      : [];
    const totalSlides = extraIndices.length + 2;
    const controller = new AbortController();
    let cancelled = false;
    setCarouselReady(false);

    async function drawCarousel() {
      try {
        const coverSrc = resolvePromoPhotoSrc(currentVehicle, activePhotoIdx);
        const [, logoRes, coverRes, ...extraResults] =
          await Promise.allSettled([
            ensurePromoCanvasFonts(),
            loadSameOriginImage(PROMO_LOGO_SRC, {
              timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
              signal: controller.signal,
            }),
            loadSameOriginImage(coverSrc, {
              timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
              signal: controller.signal,
            }),
            ...extraIndices.map((idx) =>
              loadSameOriginImage(resolvePromoPhotoSrc(currentVehicle, idx), {
                timeoutMs: IMAGE_RENDER_TIMEOUT_MS,
                signal: controller.signal,
              }),
            ),
          ]);
        if (cancelled) return;

        const logoImg =
          logoRes.status === "fulfilled" ? logoRes.value : undefined;
        const coverImg =
          coverRes.status === "fulfilled" ? coverRes.value : undefined;

        // Slide 1: Capa V2
        const firstCanvas = carouselCanvasRefs.current[0];
        const firstCtx = firstCanvas?.getContext("2d");
        if (firstCtx) {
          renderCarouselCoverSlide(firstCtx, currentVehicle, {
            photoImg: coverImg ?? null,
            logoImg: logoImg ?? null,
            badge: activeBadge,
            hook: activeHook,
          });
        }

        // Slides 2..N+1: Fotos extras em moldura limpa
        extraIndices.forEach((_, pos) => {
          const canvas = carouselCanvasRefs.current[pos + 1];
          const ctx = canvas?.getContext("2d");
          if (!ctx) return;
          const res = extraResults[pos];
          const img = res?.status === "fulfilled" ? res.value : undefined;
          renderCarouselPhotoSlide(
            ctx,
            currentVehicle,
            img ?? null,
            logoImg ?? null,
            pos + 2,
            totalSlides,
          );
        });

        // Slide final: CTA da Garagem
        const lastCanvas = carouselCanvasRefs.current[extraIndices.length + 1];
        const lastCtx = lastCanvas?.getContext("2d");
        if (lastCtx) {
          renderCarouselCtaSlide(lastCtx, currentVehicle, logoImg ?? null, {
            hook: activeHook,
          });
        }

        setCarouselReady(true);
      } catch {
        if (!cancelled) {
          setCarouselReady(false);
        }
      }
    }

    void drawCarousel();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    open,
    vehicle,
    carouselEnabled,
    effectivePhotos,
    activePhotoIdx,
    activeBadge,
    activeHook,
    activeCarouselIndicesKey,
  ]);

  if (!open || !vehicle) return null;

  const cleanHeading = [
    sanitizePromoText(vehicle.brand),
    sanitizePromoText(vehicle.model),
    sanitizePromoText(vehicle.version),
  ]
    .filter(Boolean)
    .join(" ");

  const defaultInstagramText = buildInstagramPromo(vehicle, {
    hook: activeHook,
  });
  const defaultWhatsappText = buildWhatsAppPromo(vehicle, { hook: activeHook });
  const defaultOlxText = buildMarketplacePromo(vehicle, { hook: activeHook });

  const textKey = (channel: PromoTextChannel) =>
    `${vehicleKey}|${activeHook}|${channel}`;
  const instagramText =
    textOverrides[textKey("instagram")] ?? defaultInstagramText;
  const whatsappText =
    textOverrides[textKey("whatsapp")] ?? defaultWhatsappText;
  const olxText = textOverrides[textKey("olx")] ?? defaultOlxText;

  const isTextEdited = (channel: PromoTextChannel) =>
    Object.prototype.hasOwnProperty.call(textOverrides, textKey(channel));

  const selectablePhotos = effectivePhotos.slice(0, MAX_SELECTABLE_PHOTOS);
  const storyBlocked = storyFontError !== null;
  const showPhotoSelectors = photoCount > 1 || photoListError !== null;
  const isAwaitingDelivery = isAwaitingDeliveryStatus(vehicle.status);
  const soldBadgeHint = isAwaitingDelivery
    ? "Indisponível para veículos vendidos ou aguardando entrega."
    : "Indisponível para veículos vendidos.";

  function getLiveReadinessState(): PromoDownloadReadinessState {
    const liveFontFamily = storyFontFamilyRef.current || storyFontFamily;
    return {
      open,
      busyAction,
      expectedNonStoryKey,
      readyNonStoryKey: readyNonStoryKeyRef.current,
      expectedStoryKey:
        isWaitingForPhotoList || isWaitingForAutoDetail
          ? ""
          : buildPromoStoryRenderKey({
              vehicleId: vehicleKey,
              photoIdx: activePhotoIdx,
              detailIdx: activeDetailIdx,
              arrivalTag: arrivalTagEnabled,
              badge: activeBadge,
              hook: activeHook,
              storyFontFamily: liveFontFamily,
            }),
      readyStoryKey: readyStoryKeyRef.current,
      storyFontFamily: liveFontFamily,
      storyFontError,
      isWaitingForPhotoList,
      isWaitingForAutoDetail,
    };
  }

  function updateOverrides(
    patch: Partial<Omit<PromoModalSelectionOverrides, "vehicleId">>,
  ) {
    if (busyAction !== null) return;
    setErrorMessage(null);
    setOverrides((prev) => ({
      ...(prev.vehicleId === vehicleKey ? prev : { vehicleId: vehicleKey }),
      vehicleId: vehicleKey,
      ...patch,
    }));
  }

  function handleRetryPhotoList() {
    if (busyAction !== null || !vehicleKey) return;
    setErrorMessage(null);
    setPhotoListState({
      vehicleId: vehicleKey,
      status: "loading",
      photos: null,
      errorMessage: null,
    });
    setPhotoListRetryNonce((n) => n + 1);
  }

  function abortIfDownloadStale(
    target: PromoDownloadTarget,
    captured: PromoDownloadKeySnapshot,
  ): boolean {
    const check = shouldAbortPromoDownload(target, captured, {
      readyNonStoryKey: readyNonStoryKeyRef.current,
      readyStoryKey: readyStoryKeyRef.current,
    });
    if (check.abort) {
      const msg = check.reason ?? PROMO_DOWNLOAD_ABORTED_MESSAGE;
      setErrorMessage(msg);
      toast.warning(msg);
      return true;
    }
    return false;
  }

  function getCanvasByKind(kind: PromoArtKind): HTMLCanvasElement | null {
    if (kind === "feed") return feedCanvasRef.current;
    if (kind === "story") return storyCanvasRef.current;
    return coverCanvasRef.current;
  }

  async function revalidateStoryFontBeforeExport(): Promise<boolean> {
    const family =
      storyFontFamilyRef.current || resolveStoryFontFamilyFromDom();
    const check = await ensureStoryV2FontLoaded(family);
    if (!check.ok || !check.family) {
      clearCanvas(storyCanvasRef.current);
      readyStoryKeyRef.current = null;
      storyFontFamilyRef.current = "";
      setReadyStoryKey(null);
      setStoryFontFamily("");
      setStoryFontError(STORY_FONT_ERROR_MESSAGE);
      setErrorMessage(STORY_FONT_ERROR_MESSAGE);
      toast.error(STORY_FONT_ERROR_MESSAGE);
      return false;
    }
    return true;
  }

  async function collectCarouselZipEntries(): Promise<
    Array<{ name: string; data: Uint8Array }>
  > {
    const entries: Array<{ name: string; data: Uint8Array }> = [];
    for (let idx = 0; idx < carouselTotalSlides; idx++) {
      const canvas = carouselCanvasRefs.current[idx];
      if (!canvas) continue;
      const blob = await canvasToPngBlob(canvas);
      if (!blob) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      entries.push({
        name: buildCarouselSlideFileName(vehicle!, idx + 1),
        data: bytes,
      });
    }
    return entries;
  }

  async function handleDownloadSingle(kind: PromoArtKind) {
    if (!vehicle) return;
    const liveBefore = getLiveReadinessState();
    const decision = canDownloadPromoArt(kind, liveBefore);
    if (!decision.allowed) {
      const msg = decision.reason ?? PROMO_ART_LOADING_MESSAGE;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const capturedKeys: PromoDownloadKeySnapshot = {
      expectedNonStoryKey: liveBefore.expectedNonStoryKey,
      expectedStoryKey: liveBefore.expectedStoryKey,
    };

    setErrorMessage(null);
    setBusyAction(kind);
    try {
      if (kind === "story") {
        const fontOk = await revalidateStoryFontBeforeExport();
        if (!fontOk) return;
        if (abortIfDownloadStale(kind, capturedKeys)) return;
      }

      const canvas = getCanvasByKind(kind);
      if (!canvas) {
        throw new Error(PROMO_ART_LOADING_MESSAGE);
      }
      const blob = await canvasToPngBlob(canvas);
      if (abortIfDownloadStale(kind, capturedKeys)) return;
      if (!blob) {
        throw new Error("Não foi possível gerar o arquivo PNG.");
      }
      const fileName = buildPromoFileName(vehicle, kind);
      triggerBlobDownload(blob, fileName);
      toast.success(`${PROMO_ART_SPECS[kind].shortLabel} baixado.`);
    } catch {
      const msg = "Não foi possível baixar a imagem agora. Tente novamente.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareSingle(kind: PromoArtKind) {
    if (!vehicle) return;
    const liveBefore = getLiveReadinessState();
    const decision = canDownloadPromoArt(kind, liveBefore);
    if (!decision.allowed) {
      const msg = decision.reason ?? PROMO_ART_LOADING_MESSAGE;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const capturedKeys: PromoDownloadKeySnapshot = {
      expectedNonStoryKey: liveBefore.expectedNonStoryKey,
      expectedStoryKey: liveBefore.expectedStoryKey,
    };

    setErrorMessage(null);
    setBusyAction(`share-${kind}`);
    try {
      if (kind === "story") {
        const fontOk = await revalidateStoryFontBeforeExport();
        if (!fontOk) return;
        if (abortIfDownloadStale(kind, capturedKeys)) return;
      }

      const canvas = getCanvasByKind(kind);
      if (!canvas) throw new Error(PROMO_ART_LOADING_MESSAGE);
      const blob = await canvasToPngBlob(canvas);
      if (abortIfDownloadStale(kind, capturedKeys)) return;
      if (!blob) throw new Error("Não foi possível gerar o arquivo PNG.");

      const fileName = buildPromoFileName(vehicle, kind);
      const caption = kind === "story" ? whatsappText : instagramText;
      const result = await sharePromoFile({
        blob,
        fileName,
        title: `${cleanHeading} — Garagem`,
        text: caption,
        onFallbackDownload: triggerBlobDownload,
        onFallbackCopyText: async (text) => {
          if (typeof navigator !== "undefined" && navigator.clipboard) {
            await navigator.clipboard.writeText(text);
          }
        },
      });
      if (result === "shared") {
        toast.success("Arte enviada para compartilhamento.");
      } else if (result === "fallback") {
        toast.success(
          "Compartilhamento direto indisponível neste aparelho. Imagem baixada e texto copiado!",
        );
      }
    } catch {
      const msg = "Não foi possível compartilhar agora. Tente baixar a imagem.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSharePreferred() {
    const live = getLiveReadinessState();
    if (canDownloadPromoArt("story", live).allowed) {
      await handleShareSingle("story");
      return;
    }
    if (canDownloadPromoArt("feed", live).allowed) {
      await handleShareSingle("feed");
      return;
    }
    toast.error(PROMO_ART_LOADING_MESSAGE);
  }

  async function handleDownloadAllZip() {
    if (!vehicle) return;
    const liveBefore = getLiveReadinessState();
    const decision = canDownloadPromoArt("zip", liveBefore);
    if (!decision.allowed) {
      const msg = decision.reason ?? PROMO_ART_LOADING_MESSAGE;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const capturedKeys: PromoDownloadKeySnapshot = {
      expectedNonStoryKey: liveBefore.expectedNonStoryKey,
      expectedStoryKey: liveBefore.expectedStoryKey,
    };

    setErrorMessage(null);
    setBusyAction("zip");
    try {
      const fontOk = await revalidateStoryFontBeforeExport();
      if (!fontOk) return;
      if (abortIfDownloadStale("zip", capturedKeys)) return;

      const entries: Array<{ name: string; data: Uint8Array }> = [];
      for (const kind of PROMO_ART_ORDER) {
        const canvas = getCanvasByKind(kind);
        if (!canvas) {
          throw new Error("Arte não disponível.");
        }
        const blob = await canvasToPngBlob(canvas);
        if (abortIfDownloadStale("zip", capturedKeys)) return;
        if (!blob) {
          throw new Error("Falha ao exportar PNG.");
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (abortIfDownloadStale("zip", capturedKeys)) return;
        entries.push({
          name: buildPromoFileName(vehicle, kind),
          data: bytes,
        });
      }

      if (carouselEnabled && includeCarouselInZip && carouselReady) {
        const slideEntries = await collectCarouselZipEntries();
        slideEntries.forEach((entry) => {
          entries.push({ name: `carrossel/${entry.name}`, data: entry.data });
        });
      }

      const zipBytes = buildZipArchive(entries);
      const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], {
        type: "application/zip",
      });
      triggerBlobDownload(zipBlob, buildPromoZipFileName(vehicle));
      toast.success(
        carouselEnabled && includeCarouselInZip && carouselReady
          ? "Pacote ZIP com artes e carrossel baixado."
          : "Pacote ZIP com as 3 artes baixado.",
      );
    } catch {
      const msg = "Não foi possível gerar o pacote ZIP. Tente novamente.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadCarouselZip() {
    if (!vehicle || !carouselEnabled || !carouselReady) return;
    setErrorMessage(null);
    setBusyAction("carousel-zip");
    try {
      const entries = await collectCarouselZipEntries();
      if (entries.length === 0) {
        throw new Error("Slides ainda não estão prontos.");
      }
      const zipBytes = buildZipArchive(entries);
      const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], {
        type: "application/zip",
      });
      triggerBlobDownload(zipBlob, buildCarouselZipFileName(vehicle));
      toast.success(`Carrossel com ${entries.length} slides baixado.`);
    } catch {
      const msg = "Não foi possível baixar o carrossel agora.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadCarouselSlide(slideIdx: number) {
    if (!vehicle) return;
    const canvas = carouselCanvasRefs.current[slideIdx];
    if (!canvas) return;
    setBusyAction(`slide-${slideIdx}`);
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) throw new Error("Falha ao exportar slide.");
      triggerBlobDownload(
        blob,
        buildCarouselSlideFileName(vehicle, slideIdx + 1),
      );
      toast.success(`Slide ${slideIdx + 1} baixado.`);
    } catch {
      toast.error("Não foi possível baixar este slide.");
    } finally {
      setBusyAction(null);
    }
  }

  function handleOpenArtLightbox(kind: PromoArtKind) {
    const canvas = getCanvasByKind(kind);
    if (!canvas) return;
    if (!canDownloadPromoArt(kind, getLiveReadinessState()).allowed) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      setLightbox({
        title: `${PROMO_ART_SPECS[kind].label} (${PROMO_ART_SPECS[kind].width}×${PROMO_ART_SPECS[kind].height})`,
        fileName: buildPromoFileName(vehicle!, kind),
        dataUrl,
        kind,
      });
    } catch {
      toast.error("Não foi possível ampliar a prévia.");
    }
  }

  function handleOpenSlideLightbox(slideIdx: number) {
    const canvas = carouselCanvasRefs.current[slideIdx];
    if (!canvas || !carouselReady) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      setLightbox({
        title: `Slide ${slideIdx + 1} de ${carouselTotalSlides} (${CAROUSEL_SLIDE_WIDTH}×${CAROUSEL_SLIDE_HEIGHT})`,
        fileName: buildCarouselSlideFileName(vehicle!, slideIdx + 1),
        dataUrl,
        slideIndex: slideIdx,
      });
    } catch {
      toast.error("Não foi possível ampliar este slide.");
    }
  }

  function handleToggleCarouselPhoto(idx: number) {
    const current = new Set(activeCarouselIndices);
    if (current.has(idx)) {
      current.delete(idx);
    } else if (current.size < MAX_CAROUSEL_EXTRA_PHOTOS) {
      current.add(idx);
    } else {
      toast.info(
        `Selecione no máximo ${MAX_CAROUSEL_EXTRA_PHOTOS} fotos extras para o carrossel.`,
      );
      return;
    }
    setCarouselSelectionOverride({
      key: carouselSelectionKey,
      indices: Array.from(current).sort((a, b) => a - b),
    });
  }

  async function handleCopyText(key: PromoTextChannel, value: string) {
    setErrorMessage(null);
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success("Texto copiado.");
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2500);
    } catch {
      const msg = "Não foi possível copiar automaticamente. Selecione o texto.";
      setErrorMessage(msg);
      toast.error(msg);
    }
  }

  function handleTextChange(channel: PromoTextChannel, value: string) {
    setTextOverrides((prev) => ({ ...prev, [textKey(channel)]: value }));
  }

  function handleRestoreDefaultText(channel: PromoTextChannel) {
    const key = textKey(channel);
    setTextOverrides((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, key)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  const zipAllowed = canDownloadPromoArt("zip", readinessState).allowed;
  const sharePreferredAllowed =
    canDownloadPromoArt("story", readinessState).allowed ||
    canDownloadPromoArt("feed", readinessState).allowed;
  const isBusy = busyAction !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-asphalt/85 p-3 sm:p-6 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="promo-kit-title"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-5xl border border-white/20 bg-ink text-cream shadow-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-1.5 bg-brand" aria-hidden="true" />

        <div className="p-4 sm:p-6 space-y-6">
          {/* Cabeçalho */}
          <div className="flex items-start justify-between gap-4 border-b border-white/15 pb-4">
            <div>
              <h2
                id="promo-kit-title"
                className="font-display text-xl sm:text-2xl font-bold text-cream"
              >
                Kit de Divulgação
              </h2>
              <p className="mt-1 font-body text-base text-cream/85">
                {cleanHeading}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center border border-white/25 bg-asphalt px-5 font-display text-base font-semibold text-cream transition hover:border-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
            >
              Fechar
            </button>
          </div>

          {photoListError ? (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border border-brand bg-asphalt p-4 font-body text-base text-cream"
            >
              <span>{photoListError}</span>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleRetryPhotoList}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center border border-white/30 bg-ink px-4 font-display text-base font-semibold text-cream transition hover:border-brand hover:bg-brand hover:text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
              >
                Tentar de novo
              </button>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="border border-brand bg-asphalt p-4 font-body text-base text-cream"
            >
              {errorMessage}
            </div>
          ) : null}

          {storyFontError ? (
            <div
              role="alert"
              className="border border-brand bg-asphalt p-4 font-body text-base text-cream"
            >
              {storyFontError}
            </div>
          ) : null}

          {/* Controles das artes: miniaturas clicáveis, selo configurável e gancho */}
          <div className="space-y-5 border border-white/15 bg-asphalt/60 p-4">
            {showPhotoSelectors ? (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div
                  role="group"
                  aria-labelledby="promo-main-photo-label"
                  className="space-y-2"
                >
                  <p
                    id="promo-main-photo-label"
                    className="font-display text-base font-semibold text-cream"
                  >
                    Foto usada nas artes:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectablePhotos.map((_, idx) => {
                      const active = idx === activePhotoIdx;
                      const thumbSrc = resolvePromoThumbnailSrc(
                        { id: vehicleKey, photos: effectivePhotos },
                        idx,
                      );
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={isBusy}
                          aria-pressed={active}
                          onClick={() => updateOverrides({ photoIdx: idx })}
                          className={`inline-flex min-h-[48px] flex-col items-center gap-1 border p-1.5 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
                            active
                              ? "border-brand bg-brand/20 text-white ring-2 ring-brand/60"
                              : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                          }`}
                        >
                          {thumbSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumbSrc}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              className="h-14 w-20 bg-ink object-cover"
                            />
                          ) : null}
                          <span>Foto {idx + 1}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  role="group"
                  aria-labelledby="promo-detail-photo-label"
                  className="space-y-2"
                >
                  <p
                    id="promo-detail-photo-label"
                    className="font-display text-base font-semibold text-cream"
                  >
                    Foto do painel (interior):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={activeDetailIdx === null}
                      onClick={() => updateOverrides({ detailIdx: null })}
                      className={`inline-flex min-h-[48px] items-center justify-center border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
                        activeDetailIdx === null
                          ? "border-brand bg-brand text-white"
                          : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                      }`}
                    >
                      Sem painel
                    </button>
                    {selectablePhotos.map((_, idx) => {
                      const active = idx === activeDetailIdx;
                      const isMainPhoto = idx === activePhotoIdx;
                      const thumbSrc = resolvePromoThumbnailSrc(
                        { id: vehicleKey, photos: effectivePhotos },
                        idx,
                      );
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={isBusy || isMainPhoto}
                          aria-pressed={active}
                          aria-describedby={
                            isMainPhoto
                              ? "promo-detail-main-photo-hint"
                              : undefined
                          }
                          title={
                            isMainPhoto
                              ? "Já usada como foto principal"
                              : undefined
                          }
                          onClick={() => updateOverrides({ detailIdx: idx })}
                          className={`inline-flex min-h-[48px] flex-col items-center gap-1 border p-1.5 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
                            active
                              ? "border-brand bg-brand/20 text-white ring-2 ring-brand/60"
                              : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                          }`}
                        >
                          {thumbSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumbSrc}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              className="h-14 w-20 bg-ink object-cover"
                            />
                          ) : null}
                          <span>Painel {idx + 1}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p id="promo-detail-main-photo-hint" className="sr-only">
                    Já usada como foto principal.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Selo configurável + Gancho de divulgação */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div
                role="group"
                aria-labelledby="promo-badge-label"
                className="space-y-2"
              >
                <p
                  id="promo-badge-label"
                  className="font-display text-base font-semibold text-cream"
                >
                  Selo nas artes:
                </p>
                <div className="flex flex-wrap gap-2">
                  {PROMO_BADGE_OPTIONS.map((opt) => {
                    const disabled =
                      isSold || activeHook === "entregue" || isBusy;
                    const pressed = activeBadge === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={disabled}
                        aria-pressed={pressed}
                        aria-describedby={
                          isSold ? "promo-arrival-sold-hint" : undefined
                        }
                        onClick={() =>
                          updateOverrides({
                            badge: opt.value,
                            arrivalTag: opt.value !== "none",
                          })
                        }
                        className={`inline-flex min-h-[48px] items-center justify-center border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation ${
                          pressed
                            ? "border-brand bg-brand text-white"
                            : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {isSold ? (
                  <p
                    id="promo-arrival-sold-hint"
                    className="font-body text-base text-cream/75"
                  >
                    {soldBadgeHint}
                  </p>
                ) : null}
              </div>

              <div
                role="group"
                aria-labelledby="promo-hook-label"
                className="space-y-2"
              >
                <p
                  id="promo-hook-label"
                  className="font-display text-base font-semibold text-cream"
                >
                  Gancho da divulgação:
                </p>
                <div className="flex flex-wrap gap-2">
                  {PROMO_HOOK_OPTIONS.map((opt) => {
                    const disabled = isSold || isBusy;
                    const pressed = activeHook === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={disabled}
                        aria-pressed={pressed}
                        onClick={() => updateOverrides({ hook: opt.value })}
                        className={`inline-flex min-h-[48px] items-center justify-center border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation ${
                          pressed
                            ? "border-brand bg-brand text-white"
                            : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Bloco 1: Imagens e download */}
          <section className="space-y-4" aria-label="Artes prontas para baixar">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-cream">
                  1. Baixar ou compartilhar imagens
                </h3>
                <p className="font-body text-base text-cream/80">
                  Feed V2 (1080×1350), Story/Status V2 (1080×1920) e Capa V2
                  (1080×1080). Clique na arte para ampliar.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!sharePreferredAllowed}
                  onClick={() => void handleSharePreferred()}
                  className="inline-flex min-h-[52px] items-center justify-center border border-white/30 bg-asphalt px-5 font-display text-base font-bold text-cream transition hover:border-brand hover:bg-ink disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                >
                  Compartilhar agora
                </button>
                <button
                  type="button"
                  disabled={!zipAllowed}
                  onClick={() => void handleDownloadAllZip()}
                  className="inline-flex min-h-[52px] items-center justify-center bg-brand px-6 font-display text-base font-bold text-white transition hover:brightness-110 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white touch-manipulation"
                >
                  {busyAction === "zip"
                    ? "Preparando pacote..."
                    : "Baixar tudo (ZIP)"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {PROMO_ART_ORDER.map((kind) => {
                const spec = PROMO_ART_SPECS[kind];
                const canvasRef =
                  kind === "feed"
                    ? feedCanvasRef
                    : kind === "story"
                      ? storyCanvasRef
                      : coverCanvasRef;
                const buttonLabel =
                  kind === "feed"
                    ? "Baixar Feed"
                    : kind === "story"
                      ? "Baixar Story"
                      : "Baixar Capa";
                const isDisabled = !canDownloadPromoArt(kind, readinessState)
                  .allowed;
                const showStoryWaiting =
                  kind === "story" && !storyBlocked && isStoryPreparing;

                return (
                  <div
                    key={kind}
                    className="flex flex-col justify-between border border-white/15 bg-asphalt p-4 space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-base font-bold text-cream">
                          {spec.label}
                        </span>
                        <span className="border border-white/20 px-2 py-0.5 font-display text-base font-semibold text-cream/90">
                          {spec.width}×{spec.height}
                        </span>
                      </div>
                      <p className="mt-1 font-body text-base text-cream/75">
                        {spec.helperText}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isDisabled}
                      aria-label={`Ampliar prévia de ${spec.label}`}
                      aria-busy={showStoryWaiting ? true : undefined}
                      onClick={() => handleOpenArtLightbox(kind)}
                      className="flex w-full items-center justify-center border border-white/10 bg-ink/80 p-2 transition hover:border-brand/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-default"
                    >
                      {kind === "story" && storyBlocked ? (
                        <div className="flex min-h-[16rem] items-center justify-center p-4 text-center font-body text-base text-cream">
                          {storyFontError}
                        </div>
                      ) : null}
                      {showStoryWaiting ? (
                        <div
                          role="status"
                          aria-live="polite"
                          className="flex min-h-[16rem] items-center justify-center p-4 text-center font-body text-base text-cream/85"
                        >
                          {STORY_PREPARING_MESSAGE}
                        </div>
                      ) : null}
                      <canvas
                        ref={canvasRef}
                        width={spec.width}
                        height={spec.height}
                        className={
                          kind === "story" && (storyBlocked || showStoryWaiting)
                            ? "hidden"
                            : "max-h-64 w-auto max-w-full object-contain"
                        }
                      />
                    </button>

                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={isDisabled}
                        onClick={() => void handleDownloadSingle(kind)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center border border-brand bg-brand/95 px-4 font-display text-base font-bold text-white transition hover:bg-brand disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white touch-manipulation"
                      >
                        {busyAction === kind ? "Baixando..." : buttonLabel}
                      </button>
                      <button
                        type="button"
                        disabled={isDisabled}
                        aria-label={`Compartilhar ${spec.shortLabel}`}
                        onClick={() => void handleShareSingle(kind)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center border border-white/25 bg-ink px-4 font-display text-base font-semibold text-cream transition hover:border-brand hover:text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                      >
                        {busyAction === `share-${kind}`
                          ? "Preparando..."
                          : "Compartilhar"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Bloco 2: Textos prontos (editáveis com Restaurar padrão) */}
          <section
            className="space-y-4 border-t border-white/15 pt-5"
            aria-label="Textos prontos para copiar"
          >
            <h3 className="font-display text-lg font-bold text-cream">
              2. Editar e copiar textos prontos
            </h3>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Legenda do Instagram */}
              <div className="flex flex-col justify-between border border-white/15 bg-asphalt p-4 space-y-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-base font-bold text-cream">
                      Legenda do Instagram
                    </h4>
                    <button
                      type="button"
                      disabled={!isTextEdited("instagram")}
                      onClick={() => handleRestoreDefaultText("instagram")}
                      className="inline-flex min-h-[44px] items-center justify-center border border-white/20 bg-ink px-3 font-display text-base font-semibold text-cream transition hover:border-white/50 disabled:opacity-40 touch-manipulation"
                    >
                      Restaurar padrão
                    </button>
                  </div>
                  <textarea
                    rows={9}
                    value={instagramText}
                    onChange={(e) =>
                      handleTextChange("instagram", e.target.value)
                    }
                    aria-label="Legenda pronta para Instagram"
                    className="w-full border border-white/15 bg-ink p-3 font-body text-base leading-relaxed text-cream focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyText("instagram", instagramText)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-white/25 bg-ink px-4 font-display text-base font-bold text-cream transition hover:border-brand hover:bg-brand hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                >
                  <IconCopy className="h-5 w-5" />
                  {copiedKey === "instagram"
                    ? "Legenda copiada!"
                    : "Copiar legenda do Instagram"}
                </button>
              </div>

              {/* Mensagem para WhatsApp / Status */}
              <div className="flex flex-col justify-between border border-white/15 bg-asphalt p-4 space-y-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-base font-bold text-cream">
                      Mensagem para WhatsApp e Status
                    </h4>
                    <button
                      type="button"
                      disabled={!isTextEdited("whatsapp")}
                      onClick={() => handleRestoreDefaultText("whatsapp")}
                      className="inline-flex min-h-[44px] items-center justify-center border border-white/20 bg-ink px-3 font-display text-base font-semibold text-cream transition hover:border-white/50 disabled:opacity-40 touch-manipulation"
                    >
                      Restaurar padrão
                    </button>
                  </div>
                  <textarea
                    rows={9}
                    value={whatsappText}
                    onChange={(e) =>
                      handleTextChange("whatsapp", e.target.value)
                    }
                    aria-label="Mensagem pronta para WhatsApp"
                    className="w-full border border-white/15 bg-ink p-3 font-body text-base leading-relaxed text-cream focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyText("whatsapp", whatsappText)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-white/25 bg-ink px-4 font-display text-base font-bold text-cream transition hover:border-brand hover:bg-brand hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                >
                  <IconCopy className="h-5 w-5" />
                  {copiedKey === "whatsapp"
                    ? "Texto copiado!"
                    : "Copiar texto do WhatsApp"}
                </button>
              </div>
            </div>

            {/* OLX / Facebook Marketplace */}
            <div className="border border-white/15 bg-asphalt p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-base font-bold text-cream">
                    OLX / Facebook Marketplace
                  </h4>
                  <p className="font-body text-base text-cream/75">
                    Título objetivo, ficha limpa e opcionais (sem placa, chassi,
                    FIPE ou parcela).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!isTextEdited("olx")}
                  onClick={() => handleRestoreDefaultText("olx")}
                  className="inline-flex min-h-[44px] items-center justify-center border border-white/20 bg-ink px-3 font-display text-base font-semibold text-cream transition hover:border-white/50 disabled:opacity-40 touch-manipulation"
                >
                  Restaurar padrão
                </button>
              </div>
              <textarea
                rows={10}
                value={olxText}
                onChange={(e) => handleTextChange("olx", e.target.value)}
                aria-label="Texto pronto para OLX e Facebook Marketplace"
                className="w-full border border-white/15 bg-ink p-3 font-body text-base leading-relaxed text-cream focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <button
                type="button"
                onClick={() => void handleCopyText("olx", olxText)}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 border border-white/25 bg-ink px-5 font-display text-base font-bold text-cream transition hover:border-brand hover:bg-brand hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
              >
                <IconCopy className="h-5 w-5" />
                {copiedKey === "olx"
                  ? "Anúncio copiado!"
                  : "Copiar texto para OLX / Marketplace"}
              </button>
            </div>
          </section>

          {/* Bloco 3: Carrossel 4:5 (opcional) */}
          <section
            className="space-y-4 border-t border-white/15 pt-5"
            aria-label="Carrossel 4:5 opcional"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-cream">
                  3. Carrossel 4:5 (opcional)
                </h3>
                <p className="font-body text-base text-cream/75">
                  Capa V2 + até {MAX_CAROUSEL_EXTRA_PHOTOS} fotos em moldura
                  limpa + slide final de chamada.
                </p>
              </div>
              <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-3 border border-white/20 bg-asphalt px-4 font-display text-base font-semibold text-cream touch-manipulation">
                <input
                  type="checkbox"
                  checked={carouselEnabled}
                  disabled={isBusy}
                  onChange={(e) => setCarouselEnabled(e.target.checked)}
                  className="h-5 w-5 accent-brand"
                />
                <span>Gerar carrossel 4:5</span>
              </label>
            </div>

            {carouselEnabled ? (
              <div className="space-y-4 border border-white/15 bg-asphalt/60 p-4">
                {photoCount > 1 ? (
                  <div className="space-y-2">
                    <p className="font-display text-base font-semibold text-cream">
                      Escolha até {MAX_CAROUSEL_EXTRA_PHOTOS} fotos extras (
                      {activeCarouselIndices.length}/{MAX_CAROUSEL_EXTRA_PHOTOS}
                      ):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {selectablePhotos.map((_, idx) => {
                        const selected = activeCarouselIndices.includes(idx);
                        const thumbSrc = resolvePromoThumbnailSrc(
                          { id: vehicleKey, photos: effectivePhotos },
                          idx,
                        );
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={isBusy}
                            aria-pressed={selected}
                            onClick={() => handleToggleCarouselPhoto(idx)}
                            className={`inline-flex min-h-[48px] flex-col items-center gap-1 border p-1.5 font-display text-base font-semibold transition touch-manipulation ${
                              selected
                                ? "border-brand bg-brand/20 text-white ring-2 ring-brand/60"
                                : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                            }`}
                          >
                            {thumbSrc ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumbSrc}
                                alt=""
                                aria-hidden="true"
                                loading="lazy"
                                decoding="async"
                                className="h-14 w-20 bg-ink object-cover"
                              />
                            ) : null}
                            <span>Slide +{idx + 1}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-3 border border-white/20 bg-ink px-4 font-display text-base font-semibold text-cream touch-manipulation">
                    <input
                      type="checkbox"
                      checked={includeCarouselInZip}
                      disabled={isBusy}
                      onChange={(e) =>
                        setIncludeCarouselInZip(e.target.checked)
                      }
                      className="h-5 w-5 accent-brand"
                    />
                    <span>Incluir carrossel no ZIP</span>
                  </label>
                  <button
                    type="button"
                    disabled={!carouselReady || isBusy}
                    onClick={() => void handleDownloadCarouselZip()}
                    className="inline-flex min-h-[48px] items-center justify-center bg-brand px-5 font-display text-base font-bold text-white transition hover:brightness-110 disabled:opacity-60 touch-manipulation"
                  >
                    {busyAction === "carousel-zip"
                      ? "Preparando..."
                      : `Baixar carrossel (${carouselTotalSlides} slides)`}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: carouselTotalSlides }).map(
                    (_, slideIdx) => {
                      const label =
                        slideIdx === 0
                          ? "Slide 1 · Capa V2"
                          : slideIdx === carouselTotalSlides - 1
                            ? `Slide ${slideIdx + 1} · CTA`
                            : `Slide ${slideIdx + 1} · Foto ${activeCarouselIndices[slideIdx - 1] + 1}`;
                      return (
                        <div
                          key={slideIdx}
                          className="flex flex-col justify-between border border-white/15 bg-ink p-3 space-y-2"
                        >
                          <p className="font-display text-base font-semibold text-cream">
                            {label}
                          </p>
                          <button
                            type="button"
                            disabled={!carouselReady}
                            aria-label={`Ampliar ${label}`}
                            onClick={() => handleOpenSlideLightbox(slideIdx)}
                            className="flex w-full items-center justify-center border border-white/10 bg-asphalt p-1.5 transition hover:border-brand/70"
                          >
                            <canvas
                              ref={(el) => {
                                carouselCanvasRefs.current[slideIdx] = el;
                              }}
                              width={CAROUSEL_SLIDE_WIDTH}
                              height={CAROUSEL_SLIDE_HEIGHT}
                              className="max-h-52 w-auto max-w-full object-contain"
                            />
                          </button>
                          <button
                            type="button"
                            disabled={!carouselReady || isBusy}
                            onClick={() =>
                              void handleDownloadCarouselSlide(slideIdx)
                            }
                            className="inline-flex min-h-[48px] w-full items-center justify-center border border-white/25 bg-asphalt px-3 font-display text-base font-semibold text-cream transition hover:border-brand hover:bg-brand hover:text-white disabled:opacity-60 touch-manipulation"
                          >
                            Baixar slide {slideIdx + 1}
                          </button>
                        </div>
                      );
                    },
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {/* Prévia ampliada (lightbox) */}
      {lightbox ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Prévia ampliada: ${lightbox.title}`}
          onClick={(e) => {
            e.stopPropagation();
            setLightbox(null);
          }}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-asphalt/95 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-4xl flex-col items-center gap-4 border border-white/20 bg-ink p-4 shadow-2xl max-h-[94vh]"
          >
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <p className="font-display text-base font-bold text-cream">
                {lightbox.title}
              </p>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="inline-flex min-h-[48px] items-center justify-center border border-white/25 bg-asphalt px-4 font-display text-base font-semibold text-cream hover:border-white/50 touch-manipulation"
              >
                Fechar prévia
              </button>
            </div>
            <div className="flex max-h-[70vh] w-full items-center justify-center overflow-auto bg-asphalt p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.dataUrl}
                alt={lightbox.title}
                className="max-h-[68vh] w-auto max-w-full object-contain"
              />
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {lightbox.kind ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDownloadSingle(lightbox.kind!)}
                    className="inline-flex min-h-[48px] items-center justify-center bg-brand px-5 font-display text-base font-bold text-white touch-manipulation"
                  >
                    Baixar imagem
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareSingle(lightbox.kind!)}
                    className="inline-flex min-h-[48px] items-center justify-center border border-white/25 bg-asphalt px-5 font-display text-base font-semibold text-cream touch-manipulation"
                  >
                    Compartilhar agora
                  </button>
                </>
              ) : lightbox.slideIndex !== undefined ? (
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadCarouselSlide(lightbox.slideIndex!)
                  }
                  className="inline-flex min-h-[48px] items-center justify-center bg-brand px-5 font-display text-base font-bold text-white touch-manipulation"
                >
                  Baixar slide
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
