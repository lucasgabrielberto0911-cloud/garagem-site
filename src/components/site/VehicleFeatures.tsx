"use client";

import { useState } from "react";
import { VehicleAccessoryChips } from "@/components/site/VehicleAccessoryChips";

const INITIAL = 8;

/** Opcionais no celular: os primeiros itens e "Ver todos (N)" que expande no lugar. */
export function VehicleFeatures({ items }: { items: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const collapsible = items.length > INITIAL + 2;
  const shown = collapsible && !open ? items.slice(0, INITIAL) : items;

  return (
    <div>
      <VehicleAccessoryChips items={shown} />
      {collapsible ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-ink/80 px-4 font-display text-sm font-semibold text-cream transition touch-manipulation hover:border-brand/70 hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light"
        >
          <span>
            {open ? "Mostrar menos" : `Ver todos os ${items.length} opcionais`}
          </span>
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 shrink-0 text-brand-light transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
