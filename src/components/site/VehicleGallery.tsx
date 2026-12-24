"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { VEHICLE_PLACEHOLDER, VehicleImage } from "@/components/VehicleImage";
import { vehiclePhotoAlt } from "@/lib/format";
import { isValidLqipDataUri } from "@/lib/photo-lqip-cache";
import {
  GALLERY_HERO_SIZES,
  galleryLcpSrc,
  galleryMobileLcpSrcSet,
  galleryPreviewSrc,
  galleryPreviewSrcSet,
  galleryThumbSrc,
  shouldLoadGallerySlide,
  type GalleryPhoto,
} from "@/lib/stock-query";

function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const PhotoLightbox = dynamic(
  () =>
    import("@/components/site/PhotoLightbox").then((mod) => mod.PhotoLightbox),
  { ssr: false },
);

/**
 * Galeria em faixa horizontal (snap). Miniaturas só no desktop,
 * para a primeira dobra do celular caber na tela.
 * A proporção 16/10 fica reservada no desktop para não pular o layout.
 */
export function VehicleGallery({
  photos,
  alt,
  coverLqip,
}: {
  photos: GalleryPhoto[];
  alt: string;
  /** Prévia inline somente da capa, gerada no servidor sem disputar a foto real. */
  coverLqip?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLUListElement>(null);
  const thumbsRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  activeRef.current = active;
  const targetScrollIndexRef = useRef<{ index: number; until: number } | null>(null);
  const [warmedSlides, setWarmedSlides] = useState<number[]>(() =>
    photos.length > 0 ? [0] : [],
  );
  const [decodedUrls, setDecodedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [lastDecodedSrc, setLastDecodedSrc] = useState<string | null>(null);
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [showThumbs, setShowThumbs] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const total = photos.length;
  const validCoverLqip = isValidLqipDataUri(coverLqip) ? coverLqip : null;

  useEffect(() => {
    if (total === 0) return;
    const targets = [active - 1, active, active + 1]
      .filter((idx) => idx >= 0 && idx < total);
    setWarmedSlides((prev) => {
      if (targets.every((idx) => prev.includes(idx))) return prev;
      const next = new Set(prev);
      for (const idx of targets) next.add(idx);
      return Array.from(next);
    });
  }, [active, total]);

  const markDecoded = useCallback((url: string) => {
    setLastDecodedSrc(url);
    setDecodedUrls((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  const markFailed = useCallback((url: string) => {
    setFailedUrls((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setShowThumbs(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const strip = thumbsRef.current;
    if (!strip) return;
    const activeBtn = strip.children[active] as HTMLElement | undefined;
    if (!activeBtn) return;
    // scrollIntoView no iOS empurra a página; rolamos só a faixa.
    const left =
      activeBtn.offsetLeft - (strip.clientWidth - activeBtn.clientWidth) / 2;
    strip.scrollTo({
      left: Math.max(0, left),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [active, showThumbs]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || total < 2) return;

    function onScroll() {
      const el = scrollerRef.current;
      if (!el) return;
      const width = el.clientWidth;
      if (width <= 0) return;
      const pending = targetScrollIndexRef.current;
      if (pending) {
        if (Math.abs(el.scrollLeft - pending.index * width) <= 2 || Date.now() > pending.until) {
          targetScrollIndexRef.current = null;
        } else {
          return;
        }
      }
      const index = Math.round(el.scrollLeft / width);
      setActive(Math.min(Math.max(index, 0), total - 1));
    }

    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [total]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || total < 2) return;
    let lastWidth = scroller.clientWidth;
    const realign = () => {
      const el = scrollerRef.current;
      if (!el) return;
      const width = el.clientWidth;
      if (width <= 0 || width === lastWidth) return;
      lastWidth = width;
      el.scrollTo({
        left: activeRef.current * width,
        behavior: "auto",
      });
    };
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(realign) : null;
    observer?.observe(scroller);
    window.addEventListener("resize", realign);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", realign);
    };
  }, [total]);

  const goTo = useCallback((index: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const next = Math.min(Math.max(index, 0), Math.max(total - 1, 0));
    targetScrollIndexRef.current = { index: next, until: Date.now() + 600 };
    activeRef.current = next;
    scroller.scrollTo({
      left: next * scroller.clientWidth,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    setActive(next);
  }, [total]);

  useEffect(() => {
    if (zoomOpen || total < 2) return;
    function onKeyDown(event: KeyboardEvent) {
      const root = rootRef.current;
      const activeEl = document.activeElement;
      if (!root || !activeEl || !root.contains(activeEl)) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(active - 1);
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(active + 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, goTo, total, zoomOpen]);

  if (total === 0) {
    return (
      <div className="gallery-root">
        <div className="gallery-frame relative aspect-[4/3] overflow-hidden border border-white/20 bg-ink">
          <VehicleImage
            src={null}
            alt={alt}
            fill
            sizes={GALLERY_HERO_SIZES}
            className="object-cover"
          />
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="gallery-root">
      <div className="gallery-frame relative aspect-[4/3] overflow-hidden border border-white/20 bg-ink">
        <ul
          ref={scrollerRef}
          className="gallery-strip absolute inset-0 flex snap-x snap-mandatory overflow-x-auto scrollbar-hide"
          aria-label={`Fotos de ${alt}`}
        >
          {photos.map((photo, index) => {
            const shouldMount =
              index === active ||
              shouldLoadGallerySlide(index, active) ||
              warmedSlides.includes(index);
            const slideSrc = index === 0 ? galleryLcpSrc(photo) : galleryPreviewSrc(photo);
            const slideSrcSet = galleryPreviewSrcSet(photo);
            const isReady = decodedUrls.has(slideSrc);
            const isFailed = failedUrls.has(slideSrc);
            const thumbSrc = galleryThumbSrc(photo);
            const previewSrc =
              thumbSrc && thumbSrc !== slideSrc
                ? thumbSrc
                : lastDecodedSrc ?? VEHICLE_PLACEHOLDER;
            const showPreview = index > 0 && !isFailed;

            return (
              <li
                key={photo.id}
                className="relative h-full w-full min-w-full shrink-0 snap-center snap-always bg-ink"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActive(index);
                    setZoomOpen(true);
                  }}
                  aria-label={`Ampliar foto ${index + 1} de ${total}`}
                  className="absolute inset-0 z-[1] cursor-zoom-in [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cream"
                >
                  <span className="sr-only">Ampliar</span>
                </button>
                {shouldMount ? (
                  <>
                    {/* Capa: o LQIP inline preenche o letterbox sem outra requisição cheia.
                        Sem LQIP, fica o degradê do contêiner. Os demais slides mantêm o preview. */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 overflow-hidden bg-ink bg-gradient-to-br from-white/[0.08] via-ink to-white/[0.03]"
                    >
                      {index === 0 ? (
                        validCoverLqip ? (
                          <div
                            data-photo-lqip=""
                            className="absolute inset-0 scale-110 bg-cover bg-center blur-2xl"
                            style={{ backgroundImage: `url("${validCoverLqip}")` }}
                          />
                        ) : null
                      ) : (
                        <>
                          {showPreview ? (
                            <VehicleImage
                              src={previewSrc}
                              alt=""
                              fill
                              sizes={GALLERY_HERO_SIZES}
                              eager={index === active}
                              className="scale-125 object-cover blur-2xl"
                            />
                          ) : null}
                          <VehicleImage
                            src={slideSrc}
                            alt=""
                            fill
                            sizes={GALLERY_HERO_SIZES}
                            srcSet={slideSrcSet}
                            eager={index === active}
                            className={`scale-125 object-cover blur-2xl transition-opacity duration-150 ${
                              isReady ? "opacity-100" : "opacity-0"
                            }`}
                          />
                        </>
                      )}
                    </div>
                    {showPreview ? (
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-150 ${
                          isReady ? "opacity-0" : "opacity-100"
                        }`}
                      >
                        <VehicleImage
                          src={previewSrc}
                          alt=""
                          fill
                          sizes={GALLERY_HERO_SIZES}
                          eager={index === active}
                          className="scale-105 object-cover blur-md"
                        />
                      </div>
                    ) : null}
                    <div
                      className={`absolute inset-0 transition-opacity duration-150 ${
                        index === 0 || isReady || isFailed ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      <VehicleImage
                        src={slideSrc}
                        alt={vehiclePhotoAlt(alt, index, total)}
                        fill
                        sizes={GALLERY_HERO_SIZES}
                        srcSet={slideSrcSet}
                        mobileSrcSet={index === 0 ? galleryMobileLcpSrcSet(photo) : undefined}
                        recoverable
                        priority={index === 0}
                        preloadImage={index === 0 ? false : undefined}
                        eager={index === active}
                        decoding={index === 0 ? "sync" : "async"}
                        onReady={() => markDecoded(slideSrc)}
                        onErrorState={() => markFailed(slideSrc)}
                        // Foto inteira no visor: cover cortava teto e chão de fotos
                        // fora do 4:3 (Uno 2013); a sobra é preenchida pelo fundo desfocado.
                        className="object-contain [-webkit-touch-callout:none]"
                      />
                    </div>
                  </>
                ) : (
                  <div
                    className="absolute inset-0 bg-ink bg-gradient-to-br from-white/[0.06] via-ink to-white/[0.03]"
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Controles fora do palco da foto: nada sobre a capa/LCP. */}
      <div
        data-gallery-controls=""
        className="mt-0.5 flex items-center justify-between gap-2 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] sm:mt-1 sm:pl-[max(1.5rem,env(safe-area-inset-left,0px))] sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))] lg:mt-2 lg:px-0"
      >
        <button
          type="button"
          onClick={() => setZoomOpen(true)}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-asphalt/15 bg-cream/95 px-2.5 font-display text-sm font-semibold leading-none text-asphalt transition touch-manipulation hover:bg-white hover:ring-2 hover:ring-brand active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:h-8 lg:h-10 lg:gap-2 lg:px-3.5"
        >
          <ExpandIcon />
          {total > 1 ? `Ver as ${total} fotos` : "Ampliar foto"}
        </button>

        {total > 1 ? (
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => goTo(activeRef.current - 1)}
              aria-label="Foto anterior"
              disabled={active === 0}
              className="flex h-7 w-8 shrink-0 items-center justify-center rounded-md border border-white/25 bg-ink text-cream transition touch-manipulation hover:border-brand active:border-brand disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream sm:h-8 sm:w-9 lg:h-10 lg:w-10"
            >
              <Arrow direction="left" />
            </button>
            <span
              data-gallery-counter=""
              className="min-w-[2.5rem] text-center text-sm font-semibold tabular-nums text-cream/90"
              aria-live="polite"
            >
              {active + 1}/{total}
            </span>
            <button
              type="button"
              onClick={() => goTo(activeRef.current + 1)}
              aria-label="Próxima foto"
              disabled={active === total - 1}
              className="flex h-7 w-8 shrink-0 items-center justify-center rounded-md border border-white/25 bg-ink text-cream transition touch-manipulation hover:border-brand active:border-brand disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream sm:h-8 sm:w-9 lg:h-10 lg:w-10"
            >
              <Arrow direction="right" />
            </button>
          </div>
        ) : null}
      </div>

      {/* A altura fica reservada desde o HTML: as miniaturas só entram depois do JS (CLS). */}
      {total > 1 ? (
        <div className="mt-2 hidden h-[4.25rem] lg:block">
          {showThumbs ? (
            <div
              ref={thumbsRef}
              className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-hide [-webkit-overflow-scrolling:touch]"
              role="tablist"
              aria-label="Miniaturas"
            >
              {photos.map((photo, index) => {
                return (
                  <button
                    key={photo.id}
                    type="button"
                    role="tab"
                    onClick={() => goTo(index)}
                    aria-label={`Ver foto ${index + 1} de ${total}`}
                    aria-selected={index === active}
                    className={`relative h-16 w-24 shrink-0 overflow-hidden border bg-asphalt transition touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream ${
                      index === active
                        ? "border-brand"
                        : "border-white/30 opacity-80 hover:opacity-100 active:opacity-100"
                    }`}
                  >
                    <VehicleImage
                      src={galleryThumbSrc(photo)}
                      alt={vehiclePhotoAlt(alt, index, total)}
                      fill
                      sizes="96px"
                      className="object-cover"
                    />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {zoomOpen ? (
        <PhotoLightbox
          photos={photos}
          alt={alt}
          index={active}
          onIndexChange={(next) => {
            setActive(next);
            const scroller = scrollerRef.current;
            if (scroller) {
              scroller.scrollTo({
                left: next * scroller.clientWidth,
                behavior: "auto",
              });
            }
          }}
          onClose={() => setZoomOpen(false)}
        />
      ) : null}
    </div>
  );
}

function ExpandIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d="M9 4H4v5" />
      <path d="M15 4h5v5" />
      <path d="M9 20H4v-5" />
      <path d="M15 20h5v-5" />
    </svg>
  );
}

function Arrow({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <path
        d={direction === "left" ? "M15 18l-6-6 6-6" : "M9 6l6 6-6 6"}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
