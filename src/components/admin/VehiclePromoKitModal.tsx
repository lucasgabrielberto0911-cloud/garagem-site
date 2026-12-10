"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  PROMO_ART_ORDER,
  PROMO_ART_SPECS,
  PROMO_LOGO_SRC,
  buildInstagramPromo,
  buildPromoFileName,
  buildPromoZipFileName,
  buildWhatsAppPromo,
  buildZipArchive,
  renderPromoArt,
  resolvePromoPhotoSrc,
  sanitizePromoText,
  type PromoArtKind,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";
import {
  resolveDefaultDetailPhotoIndex,
  shouldDefaultArrivalTag,
} from "@/lib/vehicle-promo-story-v2";
import {
  STORY_FONT_ERROR_MESSAGE,
  ensureStoryV2FontLoaded,
  resolveStoryFontFamilyFromDom,
} from "@/lib/vehicle-promo-story-fonts";
import {
  PROMO_ART_LOADING_MESSAGE,
  PROMO_DOWNLOAD_ABORTED_MESSAGE,
  buildPromoNonStoryRenderKey,
  buildPromoStoryRenderKey,
  canDownloadPromoArt,
  shouldAbortPromoDownload,
  type PromoDownloadKeySnapshot,
  type PromoDownloadReadinessState,
  type PromoDownloadTarget,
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

function loadSameOriginImage(
  src: string,
): Promise<HTMLImageElement | undefined> {
  if (!src || typeof Image === "undefined") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(undefined);
      img.src = src;
    } catch {
      resolve(undefined);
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

type ModalSelectionOverrides = {
  vehicleId: string;
  photoIdx?: number;
  detailIdx?: number | null;
  arrivalTag?: boolean;
};

const MAX_SELECTABLE_PHOTOS = 10;
const STORY_REDRAW_DEBOUNCE_MS = 50;

export function VehiclePromoKitModal({
  vehicle,
  open,
  onClose,
}: {
  vehicle: PromoVehicle | null;
  open: boolean;
  onClose: () => void;
}) {
  const [overrides, setOverrides] = useState<ModalSelectionOverrides>({
    vehicleId: "",
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [storyFontError, setStoryFontError] = useState<string | null>(null);
  const [storyFontFamily, setStoryFontFamily] = useState<string>("");
  const [readyNonStoryKey, setReadyNonStoryKey] = useState<string | null>(null);
  const [readyStoryKey, setReadyStoryKey] = useState<string | null>(null);

  const feedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const storyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const coverCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Refs síncronas evitam corrida de clique antes de um re-render concluir
  const readyNonStoryKeyRef = useRef<string | null>(null);
  const readyStoryKeyRef = useRef<string | null>(null);
  const storyFontFamilyRef = useRef<string>("");

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const vehicleKey = vehicle?.id ?? "";
  const isSold = vehicle?.status === "vendido";
  const photoCount = vehicle?.photos?.length ?? 0;
  const activeOverrides =
    overrides.vehicleId === vehicleKey ? overrides : undefined;

  const rawPhotoIdx = activeOverrides?.photoIdx ?? 0;
  const activePhotoIdx =
    photoCount > 0 ? Math.min(rawPhotoIdx, photoCount - 1) : 0;

  const defaultDetailIdx = resolveDefaultDetailPhotoIndex(
    photoCount,
    activePhotoIdx,
  );
  const rawDetailIdx =
    activeOverrides?.detailIdx !== undefined
      ? activeOverrides.detailIdx
      : defaultDetailIdx;

  // Impede que o painel seja igual à foto principal (evita duplicar a mesma foto)
  const activeDetailIdx =
    rawDetailIdx !== null && photoCount > 1 && rawDetailIdx < photoCount
      ? rawDetailIdx === activePhotoIdx
        ? defaultDetailIdx
        : rawDetailIdx
      : null;

  const defaultArrivalTag = shouldDefaultArrivalTag(vehicle);
  const arrivalTagEnabled = isSold
    ? false
    : (activeOverrides?.arrivalTag ?? defaultArrivalTag);

  const expectedNonStoryKey = buildPromoNonStoryRenderKey({
    vehicleId: vehicleKey,
    photoIdx: activePhotoIdx,
  });
  const expectedStoryKey = buildPromoStoryRenderKey({
    vehicleId: vehicleKey,
    photoIdx: activePhotoIdx,
    detailIdx: activeDetailIdx,
    arrivalTag: arrivalTagEnabled,
    storyFontFamily,
  });

  // Limpa tudo ao fechar o modal para nunca manter arte antiga em memória
  useEffect(() => {
    if (open) return;
    clearCanvas(feedCanvasRef.current);
    clearCanvas(storyCanvasRef.current);
    clearCanvas(coverCanvasRef.current);
    readyNonStoryKeyRef.current = null;
    readyStoryKeyRef.current = null;
    setReadyNonStoryKey(null);
    setReadyStoryKey(null);
    setErrorMessage(null);
    setStoryFontError(null);
  }, [open]);

  // Caminho 1 (independente): Feed e Capa — NUNCA dependem da Archivo nem da foto do painel
  useEffect(() => {
    if (!open || !vehicle) return;
    const currentVehicle: PromoVehicle = vehicle;
    const targetKey = expectedNonStoryKey;
    let cancelled = false;

    // Limpa imediatamente os canvases de Feed e Capa ao trocar veículo/foto
    clearCanvas(feedCanvasRef.current);
    clearCanvas(coverCanvasRef.current);
    readyNonStoryKeyRef.current = null;
    setReadyNonStoryKey(null);

    async function drawFeedAndCover() {
      try {
        const photoSrc = resolvePromoPhotoSrc(currentVehicle, activePhotoIdx);
        const [, photoResult, logoResult] = await Promise.allSettled([
          ensurePromoCanvasFonts(),
          loadSameOriginImage(photoSrc),
          loadSameOriginImage(PROMO_LOGO_SRC),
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
    };
  }, [open, vehicle, activePhotoIdx, expectedNonStoryKey]);

  // Caminho 2 (independente): Story V2 — exige Archivo carregada; falha no painel vira "sem painel"
  useEffect(() => {
    if (!open || !vehicle) return;
    const currentVehicle: PromoVehicle = vehicle;
    const currentVehicleId = vehicleKey;
    let cancelled = false;
    let rafId = 0;

    // Limpa imediatamente o canvas do Story ao trocar veículo ou seleção
    clearCanvas(storyCanvasRef.current);
    readyStoryKeyRef.current = null;
    setReadyStoryKey(null);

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
            loadSameOriginImage(photoSrc),
            detailSrc
              ? loadSameOriginImage(detailSrc)
              : Promise.resolve(undefined),
            loadSameOriginImage(PROMO_LOGO_SRC),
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
        // Falha ao carregar a foto do painel vira "sem painel", nunca erro global
        const detailImg =
          detailResult.status === "fulfilled" ? detailResult.value : undefined;
        const logoImg =
          logoResult.status === "fulfilled" ? logoResult.value : undefined;

        renderPromoArt(storyCtx, currentVehicle, "story", {
          photoImg: photoImg ?? null,
          logoImg: logoImg ?? null,
          detailImg: detailImg ?? null,
          arrivalTag: arrivalTagEnabled,
          storyFontFamily: fontLoaded.family,
        });

        const completedKey = buildPromoStoryRenderKey({
          vehicleId: currentVehicleId,
          photoIdx: activePhotoIdx,
          detailIdx: activeDetailIdx,
          arrivalTag: arrivalTagEnabled,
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

    // Debounce + requestAnimationFrame evita redesenhos pesados em cliques rápidos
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
      window.clearTimeout(timer);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    open,
    vehicle,
    vehicleKey,
    activePhotoIdx,
    activeDetailIdx,
    arrivalTagEnabled,
  ]);

  if (!open || !vehicle) return null;

  const cleanHeading = [
    sanitizePromoText(vehicle.brand),
    sanitizePromoText(vehicle.model),
    sanitizePromoText(vehicle.version),
  ]
    .filter(Boolean)
    .join(" ");

  const instagramText = buildInstagramPromo(vehicle);
  const whatsappText = buildWhatsAppPromo(vehicle);
  const selectablePhotos =
    vehicle.photos?.slice(0, MAX_SELECTABLE_PHOTOS) ?? [];
  const storyBlocked = storyFontError !== null;

  const readinessState: PromoDownloadReadinessState = {
    open,
    busyAction,
    expectedNonStoryKey,
    readyNonStoryKey,
    expectedStoryKey,
    readyStoryKey,
    storyFontFamily,
    storyFontError,
  };

  function getLiveReadinessState(): PromoDownloadReadinessState {
    const liveFontFamily = storyFontFamilyRef.current || storyFontFamily;
    return {
      open,
      busyAction,
      expectedNonStoryKey,
      readyNonStoryKey: readyNonStoryKeyRef.current,
      expectedStoryKey: buildPromoStoryRenderKey({
        vehicleId: vehicleKey,
        photoIdx: activePhotoIdx,
        detailIdx: activeDetailIdx,
        arrivalTag: arrivalTagEnabled,
        storyFontFamily: liveFontFamily,
      }),
      readyStoryKey: readyStoryKeyRef.current,
      storyFontFamily: liveFontFamily,
      storyFontError,
    };
  }

  function updateOverrides(
    patch: Partial<Omit<ModalSelectionOverrides, "vehicleId">>,
  ) {
    if (busyAction !== null) return;
    setErrorMessage(null);
    setOverrides((prev) => ({
      ...(prev.vehicleId === vehicleKey ? prev : { vehicleId: vehicleKey }),
      vehicleId: vehicleKey,
      ...patch,
    }));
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

      const entries = [];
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
      const zipBytes = buildZipArchive(entries);
      const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], {
        type: "application/zip",
      });
      triggerBlobDownload(zipBlob, buildPromoZipFileName(vehicle));
      toast.success("Pacote ZIP com as 3 artes baixado.");
    } catch {
      const msg = "Não foi possível gerar o pacote ZIP. Tente novamente.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyText(key: "instagram" | "whatsapp", value: string) {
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

  const zipAllowed = canDownloadPromoArt("zip", readinessState).allowed;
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
              className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center border border-white/20 bg-asphalt px-3 font-display text-base font-semibold text-cream transition hover:border-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
            >
              Fechar
            </button>
          </div>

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

          {/* Controles das artes: foto principal, foto do painel (interior) e selo do Story */}
          <div className="space-y-4 border border-white/15 bg-asphalt/60 p-4">
            {photoCount > 1 ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={isBusy}
                          aria-pressed={active}
                          onClick={() => updateOverrides({ photoIdx: idx })}
                          className={`min-h-[48px] min-w-[48px] border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
                            active
                              ? "border-brand bg-brand text-white"
                              : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                          }`}
                        >
                          Foto {idx + 1}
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
                      className={`min-h-[48px] border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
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
                          className={`min-h-[48px] min-w-[48px] border px-4 font-display text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 touch-manipulation ${
                            active
                              ? "border-brand bg-brand text-white"
                              : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                          }`}
                        >
                          Painel {idx + 1}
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

            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`inline-flex min-h-[48px] items-center gap-3 border border-white/20 bg-asphalt px-4 font-display text-base font-semibold text-cream transition touch-manipulation ${
                  isSold || isBusy
                    ? "cursor-not-allowed opacity-60"
                    : "cursor-pointer hover:border-white/40"
                }`}
              >
                <input
                  type="checkbox"
                  checked={arrivalTagEnabled}
                  disabled={isSold || isBusy}
                  aria-describedby={
                    isSold ? "promo-arrival-sold-hint" : undefined
                  }
                  onChange={(e) =>
                    updateOverrides({ arrivalTag: e.target.checked })
                  }
                  className="h-5 w-5 accent-brand"
                />
                <span>Selo Acabou de chegar</span>
              </label>
              {isSold ? (
                <p
                  id="promo-arrival-sold-hint"
                  className="font-body text-base text-cream/75"
                >
                  Indisponível para veículos vendidos.
                </p>
              ) : null}
            </div>
          </div>

          {/* Bloco 1: Imagens e download */}
          <section className="space-y-4" aria-label="Artes prontas para baixar">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-cream">
                  1. Baixar imagens prontas
                </h3>
                <p className="font-body text-base text-cream/80">
                  Feed (1080×1350), Story/Status (1080×1920) e Capa (1080×1080)
                </p>
              </div>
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

                    <div className="flex items-center justify-center bg-ink/80 p-2 border border-white/10">
                      {kind === "story" && storyBlocked ? (
                        <div className="flex min-h-[16rem] items-center justify-center p-4 text-center font-body text-base text-cream">
                          {storyFontError}
                        </div>
                      ) : null}
                      <canvas
                        ref={canvasRef}
                        width={spec.width}
                        height={spec.height}
                        className={
                          kind === "story" && storyBlocked
                            ? "hidden"
                            : "max-h-64 w-auto max-w-full object-contain"
                        }
                      />
                    </div>

                    <button
                      type="button"
                      disabled={isDisabled}
                      onClick={() => void handleDownloadSingle(kind)}
                      className="inline-flex min-h-[48px] w-full items-center justify-center border border-brand bg-brand/95 px-4 font-display text-base font-bold text-white transition hover:bg-brand disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white touch-manipulation"
                    >
                      {busyAction === kind ? "Baixando..." : buttonLabel}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Bloco 2: Textos prontos */}
          <section
            className="space-y-4 border-t border-white/15 pt-5"
            aria-label="Textos prontos para copiar"
          >
            <h3 className="font-display text-lg font-bold text-cream">
              2. Copiar textos prontos
            </h3>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Legenda do Instagram */}
              <div className="flex flex-col justify-between border border-white/15 bg-asphalt p-4 space-y-3">
                <div className="space-y-2">
                  <h4 className="font-display text-base font-bold text-cream">
                    Legenda do Instagram
                  </h4>
                  <textarea
                    readOnly
                    rows={8}
                    value={instagramText}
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
                  <h4 className="font-display text-base font-bold text-cream">
                    Mensagem para WhatsApp e Status
                  </h4>
                  <textarea
                    readOnly
                    rows={8}
                    value={whatsappText}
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
          </section>
        </div>
      </div>
    </div>
  );
}
