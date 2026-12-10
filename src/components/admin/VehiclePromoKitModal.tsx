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
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = src;
  });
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

  const feedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const storyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const coverCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const activeDetailIdx =
    rawDetailIdx !== null && photoCount > 1 && rawDetailIdx < photoCount
      ? rawDetailIdx
      : null;

  const defaultArrivalTag = shouldDefaultArrivalTag(vehicle);
  const arrivalTagEnabled = isSold
    ? false
    : (activeOverrides?.arrivalTag ?? defaultArrivalTag);

  useEffect(() => {
    if (!open || !vehicle) return;
    const currentVehicle: PromoVehicle = vehicle;
    let cancelled = false;

    async function drawAllCanvases() {
      const photoSrc = resolvePromoPhotoSrc(currentVehicle, activePhotoIdx);
      const detailSrc =
        activeDetailIdx !== null
          ? resolvePromoPhotoSrc(currentVehicle, activeDetailIdx)
          : "";
      const storyFamilyFromDom = resolveStoryFontFamilyFromDom();

      const [, storyFontResult, photoImg, detailImg, logoImg] =
        await Promise.all([
          ensurePromoCanvasFonts(),
          ensureStoryV2FontLoaded(storyFamilyFromDom),
          loadSameOriginImage(photoSrc),
          detailSrc ? loadSameOriginImage(detailSrc) : Promise.resolve(undefined),
          loadSameOriginImage(PROMO_LOGO_SRC),
        ]);
      if (cancelled) return;

      // Feed e Capa continuam com as fontes e layout atuais, sem depender da Archivo
      const nonStoryRefs: Array<[Exclude<PromoArtKind, "story">, HTMLCanvasElement | null]> =
        [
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

      // Story V2: só desenha se a Archivo (normal + italic + extra-condensed) realmente carregou
      const storyCanvas = storyCanvasRef.current;
      if (!storyCanvas) return;
      const storyCtx = storyCanvas.getContext("2d");
      if (!storyCtx) return;

      if (!storyFontResult.ok) {
        storyCtx.clearRect(0, 0, storyCanvas.width, storyCanvas.height);
        setStoryFontError(STORY_FONT_ERROR_MESSAGE);
        return;
      }

      setStoryFontError(null);
      renderPromoArt(storyCtx, currentVehicle, "story", {
        photoImg: photoImg ?? null,
        logoImg: logoImg ?? null,
        detailImg: detailImg ?? null,
        arrivalTag: arrivalTagEnabled,
        storyFontFamily: storyFontResult.family,
      });
    }

    void drawAllCanvases();
    return () => {
      cancelled = true;
    };
  }, [open, vehicle, activePhotoIdx, activeDetailIdx, arrivalTagEnabled]);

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
  const selectablePhotos = vehicle.photos?.slice(0, MAX_SELECTABLE_PHOTOS) ?? [];
  const storyBlocked = storyFontError !== null;

  function updateOverrides(patch: Partial<Omit<ModalSelectionOverrides, "vehicleId">>) {
    setOverrides((prev) => ({
      ...(prev.vehicleId === vehicleKey ? prev : { vehicleId: vehicleKey }),
      vehicleId: vehicleKey,
      ...patch,
    }));
  }

  function getCanvasByKind(kind: PromoArtKind): HTMLCanvasElement | null {
    if (kind === "feed") return feedCanvasRef.current;
    if (kind === "story") return storyCanvasRef.current;
    return coverCanvasRef.current;
  }

  async function handleDownloadSingle(kind: PromoArtKind) {
    if (!vehicle) return;
    if (kind === "story" && storyBlocked) {
      setErrorMessage(STORY_FONT_ERROR_MESSAGE);
      toast.error(STORY_FONT_ERROR_MESSAGE);
      return;
    }
    setErrorMessage(null);
    setBusyAction(kind);
    try {
      const canvas = getCanvasByKind(kind);
      if (!canvas) {
        throw new Error("Arte ainda não está pronta.");
      }
      const blob = await canvasToPngBlob(canvas);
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
    if (storyBlocked) {
      setErrorMessage(STORY_FONT_ERROR_MESSAGE);
      toast.error(STORY_FONT_ERROR_MESSAGE);
      return;
    }
    setErrorMessage(null);
    setBusyAction("zip");
    try {
      const entries = [];
      for (const kind of PROMO_ART_ORDER) {
        const canvas = getCanvasByKind(kind);
        if (!canvas) {
          throw new Error("Arte não disponível.");
        }
        const blob = await canvasToPngBlob(canvas);
        if (!blob) {
          throw new Error("Falha ao exportar PNG.");
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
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
                <div className="space-y-2">
                  <p className="font-display text-base font-semibold text-cream">
                    Foto usada nas artes:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectablePhotos.map((_, idx) => {
                      const active = idx === activePhotoIdx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => updateOverrides({ photoIdx: idx })}
                          className={`min-h-[48px] min-w-[48px] border px-4 font-display text-base font-semibold transition touch-manipulation ${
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

                <div className="space-y-2">
                  <p className="font-display text-base font-semibold text-cream">
                    Foto do painel (interior):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updateOverrides({ detailIdx: null })}
                      className={`min-h-[48px] border px-4 font-display text-base font-semibold transition touch-manipulation ${
                        activeDetailIdx === null
                          ? "border-brand bg-brand text-white"
                          : "border-white/20 bg-asphalt text-cream hover:border-white/40"
                      }`}
                    >
                      Sem painel
                    </button>
                    {selectablePhotos.map((_, idx) => {
                      const active = idx === activeDetailIdx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => updateOverrides({ detailIdx: idx })}
                          className={`min-h-[48px] min-w-[48px] border px-4 font-display text-base font-semibold transition touch-manipulation ${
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
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-3 border border-white/20 bg-asphalt px-4 font-display text-base font-semibold text-cream transition hover:border-white/40 touch-manipulation">
                <input
                  type="checkbox"
                  checked={arrivalTagEnabled}
                  disabled={isSold}
                  onChange={(e) =>
                    updateOverrides({ arrivalTag: e.target.checked })
                  }
                  className="h-5 w-5 accent-brand"
                />
                <span>Selo Acabou de chegar</span>
              </label>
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
                disabled={busyAction !== null || storyBlocked}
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
                const isDisabled =
                  busyAction !== null || (kind === "story" && storyBlocked);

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
