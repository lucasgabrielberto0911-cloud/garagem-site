"use client";

import type { ReactNode } from "react";
import { useHotLeadViewedCars } from "@/components/site/RememberHotLeadVehicle";
import { applyHotLeadAlsoViewed } from "@/lib/hot-lead";
import { trackWhatsAppClick, type VehicleFunnelRef } from "@/lib/meta-pixel";
import { whatsappPreconnectHandlers } from "@/lib/whatsapp-preconnect";

export function TrackedWhatsAppLink({
  href,
  trackingLabel,
  className,
  children,
  ariaLabel,
  vehicleId,
  slug,
  pageOrigin,
}: {
  href: string;
  trackingLabel: string;
  className?: string;
  children?: ReactNode;
  ariaLabel?: string;
  vehicleId?: string;
  slug?: string;
  pageOrigin?: string;
}) {
  const isFicha = pageOrigin === "ficha";
  const viewedCars = useHotLeadViewedCars(isFicha);
  const resolvedHref =
    isFicha && viewedCars.length > 0
      ? applyHotLeadAlsoViewed(href, viewedCars, { id: vehicleId, slug })
      : href;
  const funnel: VehicleFunnelRef | undefined =
    vehicleId || pageOrigin ? { vehicleId, slug, pageOrigin } : undefined;
  return (
    <a
      href={resolvedHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ariaLabel}
      {...whatsappPreconnectHandlers(resolvedHref)}
      onClick={(event) => {
        trackWhatsAppClick(trackingLabel, funnel);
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
      className={className}
    >
      {children}
    </a>
  );
}
