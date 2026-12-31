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
  "mt-1.5 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2.5 text-base leading-snug text-cream placeholder:text-cream/45 lg:text-[13.5px] focus:border-brand/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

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
  const hasVehicle = input.vehicle.trim().length > 0;
  const hasTime = input.time.trim().length > 0;
  const complete = isChatVisitComplete(input);
  const href = complete ? chatVisitWhatsAppUrl(input) : undefined;
  const set = (key: keyof ChatVisitInput) => (value: string) =>
    setInput((prev) => ({ ...prev, [key]: value }));

  const missingHint =
    !hasVehicle && !hasTime
      ? "Informe o carro e o horário desejado para liberar o envio."
      : !hasVehicle
        ? "Informe o carro de interesse para liberar o envio."
        : !hasTime
          ? "Escolha ou digite o horário desejado para liberar o envio."
          : null;

  return (
    <div
      id="chat-visit-panel"
      role="group"
      aria-label="Marcar visita"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#111114] px-4 py-5 lg:px-5"
    >
      <div className="mx-auto flex w-full max-w-[460px] flex-1 flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-[17px] font-semibold leading-tight tracking-[-0.015em] text-cream">
              Marcar visita
            </p>
            <p className="mt-1 text-[13px] leading-snug text-cream/65">
              A mensagem já abre pronta no WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.04] text-xl leading-none text-cream/75 transition hover:border-white/[0.2] hover:bg-white/[0.09] hover:text-cream before:absolute before:-inset-1 before:content-['']"
          >
            ×
          </button>
        </div>

        <label className="block text-[12.5px] font-medium text-cream/80">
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

        <div className="space-y-2">
          <label className="block text-[12.5px] font-medium text-cream/80">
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
          <div className="grid grid-cols-2 gap-2">
            {VISIT_TIME_OPTIONS.map((option) => {
              const selected = input.time === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => set("time")(option)}
                  className={`min-h-10 rounded-xl border px-3 py-2 text-center text-[12.5px] font-medium leading-tight transition touch-manipulation ${
                    selected
                      ? "border-brand bg-brand/20 text-cream shadow-[inset_0_0_0_1px_rgba(232,24,28,0.28)]"
                      : "border-white/[0.11] bg-white/[0.04] text-cream/80 hover:border-white/[0.24] hover:bg-white/[0.08] hover:text-cream"
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block text-[12.5px] font-medium text-cream/80">
          Dúvidas (opcional)
          <input
            className={FIELD}
            value={input.questions}
            maxLength={300}
            onChange={(e) => set("questions")(e.target.value)}
            placeholder="Ex.: aceita troca? financia?"
          />
        </label>

        <div className="mt-auto space-y-2.5 pt-2">
          {missingHint ? (
            <p className="text-[12px] leading-snug text-cream/60">
              {missingHint}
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
                if (!hasVehicle) vehicleInputRef.current?.focus();
                else if (!hasTime) timeInputRef.current?.focus();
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
            className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 font-display text-[14px] font-semibold text-white shadow-[0_8px_22px_-12px_rgba(232,24,28,0.8)] transition ${
              complete ? "hover:bg-[#F0282C] active:bg-[#C8121A]" : "opacity-45"
            }`}
          >
            <IconWhatsApp className="h-4 w-4" />
            Enviar pelo WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}
