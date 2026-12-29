"use client";

import { useHideStockCardInterest } from "@/components/site/HideStockCardInterest";
import { VehicleLeadHit } from "@/lib/funnel-events";
import { IconWhatsApp } from "@/components/site/icons";
import { trackWhatsAppClick } from "@/lib/meta-pixel";
import {
  whatsappCampaignFromLabel,
  whatsappContentFromVehicle,
  whatsappUrl,
  type WhatsAppCampaign,
} from "@/lib/site";
import {
  buildWhatsAppCarMessage,
  type WhatsAppCarPageOrigin,
} from "@/lib/whatsapp-car-message";
import { whatsappPreconnectHandlers } from "@/lib/whatsapp-preconnect";

/**
 * Atalho de conversão no card: o interessado fala no WhatsApp sem abrir a ficha.
 * Fica fora do link do anúncio para não misturar navegação e lead.
 */
export function VehicleCardWhatsApp({
  vehicleId,
  label,
  message,
  value,
  make,
  model,
  version,
  status,
  year,
  path,
  className = "",
  variant = "bar",
  trackingLabel = "vehicle-card",
  campaign,
  pageOrigin,
  showOnStockList = false,
  catalog,
}: {
  vehicleId: string;
  label: string;
  message?: string;
  value: number;
  make: string;
  model: string;
  version?: string | null;
  status?: string | null;
  year: number;
  path?: string;
  className?: string;
  variant?: "bar" | "chat" | "chat-compact";
  trackingLabel?: string;
  campaign?: WhatsAppCampaign;
  pageOrigin?: WhatsAppCarPageOrigin;
  /** O novo card mobile reutiliza a barra original mesmo dentro do estoque. */
  showOnStockList?: boolean;
  catalog?: boolean;
}) {
  const hideOnStockList = useHideStockCardInterest();
  const compact = variant === "chat-compact";
  const chat = variant === "chat" || compact;
  if (hideOnStockList && !chat && !showOnStockList) return null;
  const resolvedOrigin: WhatsAppCarPageOrigin =
    pageOrigin ?? (chat ? "chat" : "card do estoque");
  const text =
    message ??
    buildWhatsAppCarMessage({
      id: vehicleId,
      brand: make,
      model,
      version,
      label,
      yearModel: year,
      price: value,
      status,
      path,
      pageOrigin: resolvedOrigin,
    });
  const content = whatsappContentFromVehicle({ id: vehicleId, path });
  const href = whatsappUrl(text, {
    campaign: campaign ?? whatsappCampaignFromLabel(trackingLabel),
    content,
    car: { id: vehicleId, path, brand: make, model },
  });
  return (
    <VehicleLeadHit
      contentId={vehicleId}
      contentName={label}
      value={value}
      make={make}
      model={model}
      year={year}
      catalog={catalog}
    >
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        {...whatsappPreconnectHandlers(href)}
        onClick={(event) => {
          event.stopPropagation();
          trackWhatsAppClick(trackingLabel, {
            vehicleId,
            slug: content,
            pageOrigin: resolvedOrigin,
          });
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            event.preventDefault();
            const url = event.currentTarget.href;
            void import("@/lib/offline-whatsapp").then(({ queueWhatsAppIfOffline }) =>
              queueWhatsAppIfOffline({
                url,
                label: trackingLabel,
                vehicleId,
              }),
            );
          }
        }}
        aria-label={`Tenho interesse em ${label} pelo WhatsApp`}
        className={
          compact
            ? `relative z-[1] pointer-events-auto mt-1.5 inline-flex h-7 items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.04] px-2.5 font-display text-[11.5px] font-semibold text-cream/90 transition hover:border-[#25D366]/45 hover:bg-[#25D366]/[0.1] hover:text-cream before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] touch-manipulation ${className}`
            : chat
            ? `relative z-[1] inline-flex min-h-11 shrink-0 items-center justify-center gap-2 px-4 text-[13px] font-medium text-cream/85 transition touch-manipulation hover:bg-[#25D366]/[0.08] hover:text-cream ${className}`
            : `inline-flex min-h-[44px] w-full items-center justify-center gap-2 border-t border-white/10 bg-[#25D366] px-2 font-display text-[14px] font-semibold text-asphalt transition touch-manipulation hover:bg-[#1fbe5a] ${className}`
        }
      >
        <IconWhatsApp
          className={compact ? "h-3.5 w-3.5 shrink-0 text-[#25D366]" : chat ? "h-[18px] w-[18px] shrink-0 text-[#25D366]" : "h-4 w-4 shrink-0 text-asphalt"}
        />
        {compact ? "WhatsApp" : chat ? "WhatsApp" : "Tenho interesse"}
      </a>
    </VehicleLeadHit>
  );
}
