"use client";

import Link from "next/link";
import { IconArrowRight } from "@/components/site/icons";
import {
  chatVehicleGear,
  chatVehicleLabel,
  chatVehiclePrice,
  type ChatVehicleCard as ChatVehicleCardData,
} from "@/lib/chat-cards";
import { publicVehiclePhotoSrc } from "@/lib/public-photo-url";

const VEHICLE_PLACEHOLDER = "/branding/placeholder-car.png";

/**
 * Card unificado do assistente: foto, identificação, meta, preço e explicação
 * curta de vendedor no mesmo bloco, sem WhatsApp repetido em cada item.
 */
export function ChatVehicleCard({
  vehicle,
  explanation,
  onVehicleClick,
}: {
  vehicle: ChatVehicleCardData;
  explanation?: string | null;
  onVehicleClick?: (vehicle: ChatVehicleCardData) => void;
}) {
  const photo = vehicle.photo || VEHICLE_PLACEHOLDER;
  const label = chatVehicleLabel(vehicle);
  const gear = chatVehicleGear(vehicle);
  const priceLabel = chatVehiclePrice(vehicle);
  const kmLabel = `${vehicle.km.toLocaleString("pt-BR")} km`;

  return (
    <article
      data-chat-vehicle={vehicle.id}
      className="group relative overflow-hidden rounded-2xl border border-white/[0.12] bg-[#16161a] shadow-[0_6px_20px_-14px_rgba(0,0,0,0.75)] transition hover:border-brand/45 hover:bg-[#1a1a1f]"
    >
      <Link
        href={vehicle.href}
        prefetch={false}
        onClick={() => onVehicleClick?.(vehicle)}
        aria-label={`${label} — ${priceLabel}. Abrir ficha`}
        className="absolute inset-0 z-[1] rounded-2xl touch-manipulation"
      />
      <div className="p-3 max-[359px]:p-2.5 lg:p-3.5">
        <div className="flex items-stretch gap-3 max-[359px]:gap-2.5 lg:gap-3.5">
          <span className="pointer-events-none relative aspect-[4/3] w-[104px] shrink-0 overflow-hidden rounded-xl bg-white/95 ring-1 ring-inset ring-white/[0.08] max-[359px]:w-[88px] sm:w-[116px] lg:w-[120px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- capa remota, sem cota /_next/image */}
            <img
              src={publicVehiclePhotoSrc(photo)}
              alt=""
              width={240}
              height={180}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
              onError={(event) => {
                const image = event.currentTarget;
                if (image.dataset.fallbackUsed === "1") return;
                image.dataset.fallbackUsed = "1";
                image.src = VEHICLE_PLACEHOLDER;
              }}
            />
          </span>

          <div className="pointer-events-none flex min-w-0 flex-1 flex-col justify-between py-0.5">
            <div>
              <h3 className="truncate font-display text-[15px] font-semibold leading-snug tracking-[-0.015em] text-cream max-[359px]:text-[13.5px] lg:text-[16px]">
                {vehicle.title}
              </h3>
              <p className="mt-0.5 truncate text-[12.5px] leading-4 text-cream/72 tabular-nums max-[359px]:text-[11.5px] lg:text-[13px]">
                {vehicle.year} · {kmLabel}
                {gear ? ` · ${gear}` : ""}
              </p>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span
                className={`whitespace-nowrap font-display text-[16px] font-bold leading-none tabular-nums max-[359px]:text-[14.5px] lg:text-[17px] ${
                  vehicle.sold ? "text-cream/65" : "text-cream"
                }`}
              >
                {priceLabel}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-display text-[12px] font-medium text-cream/60 transition group-hover:text-brand-light max-[359px]:text-[11px]">
                Ver ficha
                <IconArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </span>
            </div>
          </div>
        </div>

        {explanation ? (
          <p
            data-chat-car-prose=""
            className="pointer-events-none mt-2.5 text-pretty text-[13px] leading-[1.48] text-cream/86 max-[359px]:mt-2 max-[359px]:text-[12px] lg:text-[13.5px]"
          >
            {explanation}
          </p>
        ) : null}
      </div>
    </article>
  );
}
