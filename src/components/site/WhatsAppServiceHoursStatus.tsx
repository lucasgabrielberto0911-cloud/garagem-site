"use client";

import { useSyncExternalStore } from "react";
import {
  formatOfflineServiceHoursLabel,
  getServiceHoursStatus,
  type ServiceHoursConfig,
} from "@/lib/service-hours";

const listeners = new Set<() => void>();
let currentMinuteBucket = Math.floor(Date.now() / 60_000);
let intervalId: ReturnType<typeof setInterval> | null = null;

function refreshMinuteBucket() {
  const next = Math.floor(Date.now() / 60_000);
  if (next !== currentMinuteBucket) {
    currentMinuteBucket = next;
    for (const listener of listeners) {
      listener();
    }
  }
}

function subscribeMinuteClock(listener: () => void) {
  listeners.add(listener);
  if (intervalId === null) {
    intervalId = setInterval(refreshMinuteBucket, 30_000);
  }
  refreshMinuteBucket();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  };
}

function subscribeNoop() {
  return () => {};
}

function getClientMinuteBucket() {
  return currentMinuteBucket;
}

function getServerMinuteBucket() {
  return null;
}

/**
 * Status curto de expediente junto ao CTA principal de WhatsApp da ficha.
 * No HTML do servidor (ISR) fica o horário configurado (estável e sempre verdadeiro);
 * no cliente, atualiza pelo fuso America/Sao_Paulo dentro da mesma linha fixa (sem CLS).
 */
export function WhatsAppServiceHoursStatus({
  hours,
  now,
  className = "",
}: {
  hours?: ServiceHoursConfig;
  /** Uso em testes determinísticos; em produção fica indefinido. */
  now?: Date;
  className?: string;
}) {
  const minuteBucket = useSyncExternalStore(
    now ? subscribeNoop : subscribeMinuteClock,
    getClientMinuteBucket,
    getServerMinuteBucket,
  );

  const status = now
    ? getServiceHoursStatus(now, hours)
    : minuteBucket === null
      ? {
          isOpen: false,
          label: formatOfflineServiceHoursLabel(hours),
        }
      : getServiceHoursStatus(new Date(minuteBucket * 60_000), hours);

  return (
    <p
      data-whatsapp-hours-status={status.isOpen ? "open" : "closed"}
      className={`flex h-5 items-center gap-1.5 whitespace-nowrap text-sm leading-5 ${
        status.isOpen ? "text-cream/90" : "text-muted"
      } ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${
          status.isOpen ? "bg-[#25D366]" : "bg-muted/60"
        }`}
      />
      <span>{status.label}</span>
    </p>
  );
}
