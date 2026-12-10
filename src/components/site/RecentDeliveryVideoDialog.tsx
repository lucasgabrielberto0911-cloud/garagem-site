"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  formatVideoDuration,
  type RecentDeliveryCardItem,
} from "@/lib/vendidos-recentes";

type VideoDialogContextValue = {
  openVideo: (
    item: RecentDeliveryCardItem,
    trigger: HTMLButtonElement | null,
  ) => void;
};

const VideoDialogContext = createContext<VideoDialogContextValue | null>(null);

const OPEN_EVENT_NAME = "garagem:recent-delivery-video-open";

/**
 * Gerencia um único `<dialog>` modal por seção (e coordena com outros na página)
 * para garantir um vídeo por vez, montagem sob demanda e liberação de rede ao fechar.
 */
export function RecentDeliveryVideoScope({
  children,
}: {
  children: ReactNode;
}) {
  const scopeId = useId();
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [active, setActive] = useState<RecentDeliveryCardItem | null>(null);

  const releaseVideoMedia = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch {
      // ignora em ambientes sem mídia HTML5 completa
    }
  }, []);

  const restoreFocus = useCallback(() => {
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger && trigger.isConnected) {
      trigger.focus();
    }
  }, []);

  const finalizeClose = useCallback(() => {
    releaseVideoMedia();
    setActive(null);
    restoreFocus();
  }, [releaseVideoMedia, restoreFocus]);

  const closeVideo = useCallback(() => {
    releaseVideoMedia();
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
      return;
    }
    finalizeClose();
  }, [finalizeClose, releaseVideoMedia]);

  // Garante um vídeo por vez mesmo quando há mais de um bloco na página.
  useEffect(() => {
    const onOtherOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ scopeId?: string }>).detail;
      if (detail?.scopeId !== scopeId && dialogRef.current?.open) {
        closeVideo();
      }
    };
    window.addEventListener(OPEN_EVENT_NAME, onOtherOpen);
    return () => {
      window.removeEventListener(OPEN_EVENT_NAME, onOtherOpen);
    };
  }, [closeVideo, scopeId]);

  useEffect(() => {
    return () => {
      releaseVideoMedia();
    };
  }, [releaseVideoMedia]);

  const openVideo = useCallback(
    (item: RecentDeliveryCardItem, trigger: HTMLButtonElement | null) => {
      if (!item.video) return;
      triggerRef.current = trigger;

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(OPEN_EVENT_NAME, { detail: { scopeId } }),
        );
      }

      void import("@/lib/track-event")
        .then(({ trackEvent }) => {
          trackEvent("sold_delivery_video_play", { slug: item.id });
        })
        .catch(() => {
          // tracking não pode bloquear a reprodução
        });

      // flushSync monta o <video> sincronamente dentro do gesto do usuário,
      // preservando permissão de áudio no play em Safari/iOS e Chrome Mobile.
      flushSync(() => {
        setActive(item);
      });

      const dialog = dialogRef.current;
      if (dialog && !dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }

      const video = videoRef.current;
      if (video) {
        if (typeof video.focus === "function") {
          video.focus();
        }
        if (typeof video.play === "function") {
          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(() => {
              // Controles nativos permanecem visíveis se o navegador exigir toque extra.
            });
          }
        }
      }
    },
    [scopeId],
  );

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) {
      closeVideo();
    }
  };

  return (
    <VideoDialogContext.Provider value={{ openVideo }}>
      {children}
      <dialog
        ref={dialogRef}
        data-recent-delivery-dialog=""
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClose={finalizeClose}
        onClick={handleBackdropClick}
        className="m-auto w-[min(94vw,420px)] max-w-none overflow-hidden rounded-2xl border border-white/15 bg-black p-0 text-cream shadow-2xl backdrop:bg-black/85 motion-reduce:transition-none"
      >
        <p id={descId} className="sr-only">
          Vídeo da entrega. Use os controles do player; Esc fecha.
        </p>
        {active?.video ? (
          <div className="flex flex-col bg-black">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p
                  id={titleId}
                  className="truncate font-display text-[15px] font-bold leading-snug text-cream sm:text-base"
                >
                  {active.label}
                </p>
                <p className="truncate text-sm leading-snug text-muted">
                  {[active.monthLabel, active.city].filter(Boolean).join(" · ")}
                </p>
              </div>
              <button
                type="button"
                onClick={closeVideo}
                aria-label="Fechar vídeo"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-cream transition hover:bg-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream touch-manipulation motion-reduce:transition-none"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M18 6L6 18" />
                  <path d="M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex items-center justify-center bg-black">
              <video
                ref={videoRef}
                data-recent-delivery-video=""
                tabIndex={-1}
                src={active.video.src}
                poster={active.video.posterSrc}
                width={active.video.width}
                height={active.video.height}
                controls
                playsInline
                preload="none"
                className="max-h-[78dvh] w-full bg-black object-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cream"
              />
            </div>
          </div>
        ) : null}
      </dialog>
    </VideoDialogContext.Provider>
  );
}

/**
 * Botão de play sobre o pôster/foto da entrega (montado apenas quando `item.video` existe).
 * Alvo clicável ≥ 44px e rótulo acessível com o nome do veículo.
 */
export function RecentDeliveryPlayButton({
  item,
}: {
  item: RecentDeliveryCardItem;
}) {
  const ctx = useContext(VideoDialogContext);
  if (!item.video || !ctx) return null;

  const duration = formatVideoDuration(item.video.durationSec);

  return (
    <button
      type="button"
      data-recent-delivery-play=""
      aria-label={item.playLabel}
      onClick={(event) => ctx.openVideo(item, event.currentTarget)}
      className="group/play absolute inset-0 z-[3] flex items-center justify-center bg-gradient-to-t from-black/55 via-black/15 to-transparent transition-colors duration-200 hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cream touch-manipulation motion-reduce:transition-none"
    >
      <span
        aria-hidden="true"
        className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-brand/95 text-white shadow-[0_8px_24px_rgba(0,0,0,0.55)] ring-2 ring-white/25 transition-transform duration-200 motion-reduce:transition-none group-hover/play:scale-105 group-hover/play:bg-brand"
      >
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className="ml-0.5 h-6 w-6"
        >
          <path d="M8 5.14v13.72a1 1 0 001.53.85l11.02-6.86a1 1 0 000-1.7L9.53 4.29A1 1 0 008 5.14z" />
        </svg>
      </span>
      {duration ? (
        <span
          aria-hidden="true"
          className="absolute bottom-2 right-2 rounded bg-black/75 px-2 py-0.5 font-display text-sm font-semibold leading-tight tabular-nums text-cream sm:bottom-2.5 sm:right-2.5"
        >
          {duration}
        </span>
      ) : null}
    </button>
  );
}
