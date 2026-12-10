import { RecentDeliveryPlayButton } from "@/components/site/RecentDeliveryVideoDialog";
import type { RecentDeliveryCardItem } from "@/lib/vendidos-recentes";

export function RecentDeliveryCard({
  item,
  sizes,
  isEager = false,
  isFirst = false,
}: {
  item: RecentDeliveryCardItem;
  sizes: string;
  isEager?: boolean;
  isFirst?: boolean;
}) {
  const meta = [item.monthLabel, item.city].filter(Boolean).join(" · ");
  const safeLqip = !isEager ? item.image.lqip : null;

  return (
    <figure data-recent-delivery-card="" className="group m-0 min-w-0">
      <div
        data-recent-delivery-box=""
        className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-ink bg-gradient-to-br from-white/[0.08] via-white/[0.04] to-white/[0.02] shadow-[0_10px_28px_-14px_rgba(0,0,0,0.65)] transition-shadow duration-300 motion-reduce:transition-none lg:group-hover:shadow-[0_18px_40px_-10px_rgba(217,21,25,0.45)]"
      >
        {safeLqip ? (
          <span
            aria-hidden="true"
            data-recent-delivery-lqip=""
            className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center blur-[12px]"
            style={{ backgroundImage: `url("${safeLqip}")` }}
          />
        ) : null}
        {/* eslint-disable-next-line @next/next/no-img-element -- webp estático local com srcset responsivo e LQIP inline */}
        <img
          src={item.image.src}
          srcSet={item.image.srcSet}
          sizes={sizes}
          alt={item.video ? "" : item.alt}
          width={item.image.width}
          height={item.image.height}
          loading={isEager ? "eager" : "lazy"}
          fetchPriority={isFirst ? "high" : undefined}
          decoding="async"
          draggable={false}
          className="relative z-[1] h-full w-full object-cover transition-transform duration-300 ease-out motion-reduce:transition-none lg:motion-safe:group-hover:scale-[1.03]"
        />
        {!item.art ? (
          <span
            aria-hidden="true"
            data-recent-sold-badge=""
            className="pointer-events-none absolute left-2 top-2 z-[2] inline-block -rotate-2 rounded-sm bg-brand px-2 py-1 font-display text-sm font-semibold uppercase leading-none tracking-[0.06em] text-white shadow-[0_6px_16px_rgba(0,0,0,0.48)] sm:left-3 sm:top-3 sm:px-2.5 sm:py-1 sm:tracking-[0.08em]"
          >
            VENDIDO
          </span>
        ) : null}
        {item.video ? <RecentDeliveryPlayButton item={item} /> : null}
      </div>

      <figcaption className="mt-2.5 px-0.5 sm:mt-3">
        <p
          data-recent-delivery-title=""
          className="line-clamp-2 font-display text-[15px] font-bold leading-snug tracking-tight text-cream transition-colors duration-200 motion-reduce:transition-none sm:text-base lg:group-hover:text-white"
        >
          {item.label}
        </p>
        {meta ? (
          <p
            data-recent-delivery-meta=""
            className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted"
          >
            {meta}
          </p>
        ) : null}
      </figcaption>
    </figure>
  );
}
