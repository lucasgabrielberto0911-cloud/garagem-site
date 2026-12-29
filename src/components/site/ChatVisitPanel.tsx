"use client";

import { useRef, useState } from "react";
import { IconWhatsApp } from "@/components/site/icons";
import {
  VISIT_TIME_OPTIONS,
  chatVisitWhatsAppUrl,
  isChatVisitComplete,
  type ChatVisitInput,
} from "@/lib/chat-visit";
import { trackWhatsAppClick, type VehicleFunnelRef } from "@/lib/meta-pixel";
import { queueWhatsAppIfOffline } from "@/lib/offline-whatsapp";
import { trackEvent } from "@/lib/track-event";

const FIELD =
  "mt-1 w-full rounded-xl border border-white/[0.12] bg-white/[0.045] px-3 py-2 text-base text-cream placeholder:text-cream/50 lg:text-[13px] focus:border-brand/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

/** Coleta carro, dúvidas e horário e abre o WhatsApp com a mensagem pronta. */
export function ChatVisitPanel({
  initialVehicle,
  funnel,
  onClose,
}: {
  initialVehicle?: string;
  funnel?: VehicleFunnelRef;
  onClose: () => void;
}) {
  const [input, setInput] = useState<ChatVisitInput>({
    vehicle: initialVehicle ?? "",
    questions: "",
    time: "",
  });
  const vehicleInputRef = useRef<HTMLInputElement>(null);
  const timeInputRef = useRef<HTMLInputElement>(null);
  const complete = isChatVisitComplete(input);
  const href = complete ? chatVisitWhatsAppUrl(input) : undefined;
  const set = (key: keyof ChatVisitInput) => (value: string) =>
    setInput((prev) => ({ ...prev, [key]: value }));

  return (
    <div
      id="chat-visit-panel"
      role="group"
      aria-label="Marcar visita"
      className="max-h-[min(55%,50dvh)] shrink-0 space-y-2.5 overflow-y-auto border-t border-white/[0.08] bg-asphalt/95 px-3.5 pb-2.5 pt-3 backdrop-blur-sm"
    >
      <div className="flex items-center justify-between">
        <p className="font-display text-[13px] font-semibold text-cream">Marcar visita</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="relative flex h-8 w-8 items-center justify-center rounded-full text-xl text-cream/70 transition hover:bg-white/[0.08] hover:text-cream before:absolute before:-inset-1.5 before:content-['']"
        >
          ×
        </button>
      </div>
      <label className="block text-xs text-cream/70">
        Carro de interesse <span className="text-brand-light" aria-hidden="true">*</span>
        <input
          ref={vehicleInputRef}
          className={FIELD}
          value={input.vehicle}
          maxLength={120}
          onChange={(e) => set("vehicle")(e.target.value)}
          placeholder="Ex.: Onix 2020"
        />
      </label>
      <label className="block text-xs text-cream/70">
        Dúvidas (opcional)
        <input
          className={FIELD}
          value={input.questions}
          maxLength={300}
          onChange={(e) => set("questions")(e.target.value)}
          placeholder="Ex.: aceita troca? financia?"
        />
      </label>
      <label className="block text-xs text-cream/70">
        Horário desejado <span className="text-brand-light" aria-hidden="true">*</span>
        <input
          ref={timeInputRef}
          className={FIELD}
          value={input.time}
          maxLength={80}
          onChange={(e) => set("time")(e.target.value)}
          placeholder="Ex.: sábado de manhã"
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {VISIT_TIME_OPTIONS.map((option) => {
          const selected = input.time === option;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={selected}
              onClick={() => set("time")(option)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition touch-manipulation ${
                selected
                  ? "border-brand/70 bg-brand/20 text-cream"
                  : "border-white/10 bg-white/[0.04] text-cream/75 hover:border-white/25 hover:text-cream"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
      {!complete ? (
        <p className="text-xs text-cream/50">
          Preencha o carro e o horário desejado para enviar.
        </p>
      ) : null}
      <a
        role="link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={!complete}
        onClick={(event) => {
          if (!complete || !href) {
            event.preventDefault();
            if (!input.vehicle.trim()) vehicleInputRef.current?.focus();
            else if (!input.time.trim()) timeInputRef.current?.focus();
            return;
          }
          trackEvent("chat_visit_request", { has_questions: input.questions.trim() ? 1 : 0 });
          trackWhatsAppClick("chat-visita", funnel);
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            event.preventDefault();
            void queueWhatsAppIfOffline({
              url: event.currentTarget.href || href,
              label: "chat-visita",
              vehicleId: funnel?.vehicleId,
            });
          }
          onClose();
        }}
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-[13px] font-semibold text-asphalt ${
          complete ? "" : "opacity-50"
        }`}
      >
        <IconWhatsApp className="h-4 w-4" />
        Enviar pelo WhatsApp
      </a>
    </div>
  );
}
