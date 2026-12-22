"use client";

import { useEffect, useRef, useState } from "react";
import { notifyError, notifySuccess } from "@/lib/notify";
import { canonicalVehicleShareUrl, shareVehicleLink } from "@/lib/vehicle-share";
import { site } from "@/lib/site";

type Props = {
  title: string;
  path: string;
  vehicleId?: string;
  className?: string;
  /** `compact`: um link discreto "Compartilhar" (sem share nativo, copia o link). */
  variant?: "default" | "compact";
};

const COPIED_FEEDBACK_MS = 2500;

const buttonClass =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light disabled:opacity-60";

const iconProps = {
  viewBox: "0 0 24 24",
  className: "h-4 w-4 shrink-0",
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function ShareIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="18" cy="5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="19" r="2.6" />
      <path d="m8.3 13.4 7.4 4.2M15.7 6.4 8.3 10.6" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg {...iconProps}>
      <path d="M10 13a4.5 4.5 0 0 0 6.4.4l2.4-2.4a4.5 4.5 0 0 0-6.4-6.4l-1.3 1.3" />
      <path d="M14 11a4.5 4.5 0 0 0-6.4-.4l-2.4 2.4a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...iconProps} className="h-4 w-4 shrink-0 text-brand-light">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

async function copyUrlWithFallback(url: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      // Segue para fallback clássico em navegadores restritos.
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = url;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function ShareVehicle({ title, path, className = "", variant = "default" }: Props) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  // O link compartilhado é sempre o anúncio público, mesmo em uma prévia.
  const url = canonicalVehicleShareUrl(site.url, path);
  const copied = copiedUrl === url;

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  function markCopied() {
    setCopiedUrl(url);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setCopiedUrl((current) => (current === url ? null : current));
      resetTimerRef.current = null;
    }, COPIED_FEEDBACK_MS);
  }

  async function copyLink() {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await copyUrlWithFallback(url);
      if (ok) {
        markCopied();
        notifySuccess("Link copiado");
      } else {
        notifyError("Não foi possível copiar o link. Tente novamente.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      const outcome = await shareVehicleLink(navigator, {
        title,
        text: `${title} — ${site.name}`,
        url,
      });
      if (outcome === "copied") {
        markCopied();
        notifySuccess("Link copiado para você compartilhar");
      }
    } catch {
      // Se o share nativo ou clipboard falhar no WebView, tenta fallback antes de exibir erro.
      const ok = await copyUrlWithFallback(url);
      if (ok) {
        markCopied();
        notifySuccess("Link copiado para você compartilhar");
      } else {
        notifyError("Não foi possível compartilhar. Você pode usar Copiar link.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={() => void share()}
        disabled={busy}
        aria-busy={busy}
        aria-label="Compartilhar anúncio"
        className={`inline-flex min-h-[44px] items-center gap-1.5 text-cream/85 transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light touch-manipulation disabled:opacity-60 ${className}`}
      >
        {copied ? <CheckIcon /> : <ShareIcon />}
        <span
          aria-live="polite"
          className={`underline underline-offset-4 ${copied ? "decoration-brand-light/70 text-cream" : "decoration-white/30 hover:decoration-brand"}`}
        >
          {copied ? "Link copiado" : "Compartilhar"}
        </span>
      </button>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <button
        type="button"
        onClick={() => void share()}
        disabled={busy}
        aria-busy={busy}
        className={`${buttonClass} border-white/25 bg-ink/80 text-cream hover:border-brand`}
      >
        <ShareIcon />
        <span>Compartilhar anúncio</span>
      </button>
      <button
        type="button"
        onClick={() => void copyLink()}
        disabled={busy}
        aria-label="Copiar link do anúncio"
        className={`${buttonClass} ${
          copied
            ? "border-brand/60 bg-brand/10 text-cream"
            : "border-white/15 bg-ink/60 text-cream hover:border-brand"
        }`}
      >
        {copied ? <CheckIcon /> : <LinkIcon />}
        <span aria-live="polite">{copied ? "Link copiado" : "Copiar link"}</span>
      </button>
    </div>
  );
}
