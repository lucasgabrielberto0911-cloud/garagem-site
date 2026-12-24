"use client";

import Link from "next/link";
import { useHotLeadViewedCars } from "@/components/site/RememberHotLeadVehicle";
import { WhatsAppServiceHoursStatus } from "@/components/site/WhatsAppServiceHoursStatus";
import { VehicleLeadHit } from "@/lib/funnel-events";
import { IconWhatsApp } from "@/components/site/icons";
import { formatCurrencyBRL } from "@/lib/format";
import { withHotLeadAlsoViewed } from "@/lib/hot-lead";
import { trackWhatsAppClick } from "@/lib/meta-pixel";
import type { ServiceHoursConfig } from "@/lib/service-hours";
import {
  fichaWhatsAppTracking,
  whatsappUrl,
} from "@/lib/site";
import { buildWhatsAppCarMessage } from "@/lib/whatsapp-car-message";
import { whatsappPreconnectHandlers } from "@/lib/whatsapp-preconnect";

function openWhatsApp(
  event: React.MouseEvent<HTMLAnchorElement>,
  href: string,
  label: string,
  vehicleId: string,
  slug?: string,
) {
  trackWhatsAppClick(label, { vehicleId, slug, pageOrigin: "barra fixa" });
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    event.preventDefault();
    const url = event.currentTarget.href || href;
    void import("@/lib/offline-whatsapp").then(({ queueWhatsAppIfOffline }) =>
      queueWhatsAppIfOffline({
        url,
        label,
        vehicleId,
      }),
    );
  }
}

/**
 * Barra fixa no mobile: preço à esquerda e botão de WhatsApp à direita,
 * flutuando com margem (respeita a safe-area do iPhone). Vendido não mostra
 * preço. A altura reservada está em `--ficha-sticky-bar` para o fim da página
 * não ficar por baixo. Detalhes, condições e atendimento seguem pelo WhatsApp
 * na ficha.
 */
export function VehicleMobileBar({
  vehicleId,
  vehicleSlug,
  vehiclePath,
  contentName,
  message,
  brand,
  model,
  version,
  status,
  year,
  price,
  stateOfVehicle,
  exteriorColor,
  catalogTransmission,
  bodyStyle,
  fuelType,
  postalCode,
  sold = false,
  catalog = false,
  category,
  soldHref = "/estoque",
  soldLabel = "Ver estoque",
  soldVariant = "cta",
  serviceHours,
  serviceHoursNow,
}: {
  vehicleId: string;
  vehicleSlug?: string;
  vehiclePath?: string;
  contentName: string;
  message?: string;
  brand: string;
  model: string;
  version?: string | null;
  status?: string;
  year: number;
  price: number;
  stateOfVehicle?: string;
  exteriorColor?: string;
  catalogTransmission?: string;
  bodyStyle?: string;
  fuelType?: string;
  postalCode?: string;
  sold?: boolean;
  catalog?: boolean;
  category?: string;
  soldHref?: string;
  soldLabel?: string;
  soldVariant?: "cta" | "subtle";
  serviceHours?: ServiceHoursConfig;
  serviceHoursNow?: Date;
}) {
  const isMoto = category === "moto";
  const viewedCars = useHotLeadViewedCars(!sold);
  const track = fichaWhatsAppTracking({ id: vehicleId, path: vehiclePath });
  const resolvedMessage = message
    ? withHotLeadAlsoViewed(message, viewedCars, {
        id: vehicleId,
        slug: vehicleSlug,
        path: vehiclePath,
      })
    : buildWhatsAppCarMessage({
        id: vehicleId,
        slug: vehicleSlug,
        brand,
        model,
        version,
        label: contentName,
        yearModel: year,
        price,
        status: sold ? "vendido" : status,
        sold,
        path: vehiclePath,
        isMoto,
        pageOrigin: "barra fixa",
        alsoViewed: viewedCars,
      });
  const href = whatsappUrl(resolvedMessage, track);

  return (
    <div
      data-vehicle-mobile-bar=""
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 box-border pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] lg:hidden ${
        sold
          ? "bg-gradient-to-t from-asphalt via-asphalt/95 to-transparent pt-4"
          : "bg-gradient-to-t from-asphalt from-75% via-asphalt/95 via-92% to-transparent pt-0.5"
      }`}
    >
      <div className="mx-auto max-w-6xl">
        {sold ? (
          <Link
            href={soldHref}
            prefetch={false}
            className={
              soldVariant === "subtle"
                ? "pointer-events-auto flex h-12 w-full items-center justify-center rounded-xl bg-ink px-5 font-display text-sm font-semibold text-cream shadow-lg touch-manipulation transition hover:bg-white/10"
                : "pointer-events-auto flex h-14 w-full items-center justify-center rounded-xl bg-brand px-5 font-display text-base font-semibold text-cream shadow-lg touch-manipulation"
            }
          >
            {soldLabel}
          </Link>
        ) : (
          <>
          <WhatsAppServiceHoursStatus
            hours={serviceHours}
            now={serviceHoursNow}
            className="mb-0.5 justify-center"
          />
          <div className="flex items-center gap-2">
          <p
            data-mobile-bar-price=""
            className="pointer-events-auto flex h-14 shrink-0 items-center whitespace-nowrap rounded-xl border border-white/15 bg-asphalt px-2.5 font-display text-base font-bold tracking-tight text-brand-light min-[380px]:px-3 min-[380px]:text-lg"
          >
            {formatCurrencyBRL(price)}
          </p>
          <VehicleLeadHit
            contentId={vehicleId}
            contentName={contentName}
            value={price}
            make={brand}
            model={model}
            year={year}
            stateOfVehicle={stateOfVehicle}
            exteriorColor={exteriorColor}
            transmission={catalogTransmission}
            bodyStyle={bodyStyle}
            fuelType={fuelType}
            postalCode={postalCode}
            catalog={catalog}
            status={status}
            sold={sold}
          >
            <a
              id="ficha-whatsapp"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Chamar no WhatsApp — ${contentName}`}
              {...whatsappPreconnectHandlers(href)}
              onClick={(event) =>
                openWhatsApp(event, href, "ficha-mobile", vehicleId, vehicleSlug)
              }
              className="ficha-whatsapp-cta pointer-events-auto flex h-14 min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#25D366] px-3 font-display text-[15px] font-bold text-asphalt shadow-[0_6px_18px_rgba(0,0,0,0.4)] touch-manipulation transition active:scale-[0.98] active:bg-[#1FB858] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt"
            >
              <IconWhatsApp className="h-5 w-5 shrink-0" />
              <span>
                <span className="max-[379px]:hidden">Chamar no </span>WhatsApp
              </span>
            </a>
          </VehicleLeadHit>
          </div>
          </>
        )}
      </div>
    </div>
  );
}
