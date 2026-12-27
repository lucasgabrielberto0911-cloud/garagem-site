import Link from "next/link";
import { IconArrowRight } from "@/components/site/icons";
import { RecentDeliveriesGrid } from "@/components/site/RecentDeliveriesGrid";
import { RecentDeliveryCard } from "@/components/site/RecentDeliveryCard";
import { RecentDeliveryVideoScope } from "@/components/site/RecentDeliveryVideoDialog";
import {
  RECENT_DELIVERIES_EAGER_COUNT,
  RECENT_DELIVERIES_FICHA_LIMIT,
  RECENT_DELIVERIES_GRID_SIZES,
  RECENT_DELIVERIES_HOME_LIMIT,
  RECENT_DELIVERIES_HOME_MAX_WIDTH,
  RECENT_DELIVERIES_PAGE_SIZE,
  RECENT_DELIVERIES_STRIP_SIZES,
  getRecentDeliveries,
  getRecentDeliveriesForVehicle,
  type RecentDeliveryCardItem,
} from "@/lib/vendidos-recentes";

function maybeWrapVideoScope(
  items: readonly RecentDeliveryCardItem[],
  content: React.ReactNode,
) {
  return items.some((item) => item.video !== null) ? (
    <RecentDeliveryVideoScope>{content}</RecentDeliveryVideoScope>
  ) : (
    content
  );
}

/** Seção principal da página `/vendidos` (no topo, acima do grid do Instagram). */
export function RecentDeliveriesPageSection({
  items,
}: {
  items?: readonly RecentDeliveryCardItem[];
}) {
  const deliveries =
    items ??
    getRecentDeliveries({ eagerCount: RECENT_DELIVERIES_EAGER_COUNT });
  if (deliveries.length === 0) return null;

  return (
    <section
      aria-labelledby="entregas-recentes-heading"
      data-recent-deliveries-section=""
      className="mt-8 sm:mt-10"
    >
      <div className="mb-5 sm:mb-6">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-brand-light">
          Últimos meses
        </p>
        <h2
          id="entregas-recentes-heading"
          className="mt-1 font-display text-2xl font-bold tracking-tight text-cream sm:text-3xl"
        >
          Entregas recentes
        </h2>
        <div
          className="mt-2.5 h-1 w-12 rounded-full bg-brand-gradient"
          aria-hidden="true"
        />
      </div>

      <RecentDeliveriesGrid
        items={deliveries}
        pageSize={RECENT_DELIVERIES_PAGE_SIZE}
        eagerCount={RECENT_DELIVERIES_EAGER_COUNT}
      />
    </section>
  );
}

/**
 * Faixa de entregas recentes na Home (dentro da seção Depoimentos,
 * entre os depoimentos e o link "Ver entregas e veículos vendidos").
 * Mobile: rolagem horizontal com scroll-snap. Desktop: grade de 4 colunas.
 * Tudo lazy (abaixo da dobra, sem impacto em LCP).
 */
export function HomeRecentDeliveriesStrip({
  items,
}: {
  items?: readonly RecentDeliveryCardItem[];
}) {
  const deliveries =
    items ??
    getRecentDeliveries({
      limit: RECENT_DELIVERIES_HOME_LIMIT,
      maxWidth: RECENT_DELIVERIES_HOME_MAX_WIDTH,
    });
  if (deliveries.length === 0) return null;

  const list = (
    <ul
      data-home-recent-deliveries-list=""
      className="-mx-4 mt-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 scrollbar-hide sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0"
    >
      {deliveries.map((item) => (
        <li
          key={item.id}
          data-recent-delivery-item=""
          className="w-[68vw] max-w-[240px] shrink-0 snap-start lg:w-auto lg:max-w-none"
        >
          <RecentDeliveryCard
            item={item}
            sizes={RECENT_DELIVERIES_STRIP_SIZES}
            isEager={false}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div
      data-home-recent-deliveries=""
      className="mt-8 border-t border-white/10 pt-6 sm:mt-9 sm:pt-7"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-brand-light">
            Entregas recentes
          </p>
          <h3 className="mt-1 font-display text-lg font-bold tracking-tight text-cream sm:text-xl">
            Chaves entregues pela Garagem
          </h3>
        </div>
      </div>
      {maybeWrapVideoScope(deliveries, list)}
    </div>
  );
}

/**
 * Bloco na ficha do veículo: até 4 entregas recentes do mesmo modelo.
 * Não renderiza nada quando não há entregas daquele modelo.
 */
export function VehicleModelDeliveries({
  brand,
  model,
  displayLabel,
  items,
}: {
  brand: string | null | undefined;
  model: string | null | undefined;
  displayLabel: string;
  items?: readonly RecentDeliveryCardItem[];
}) {
  const deliveries =
    items ??
    getRecentDeliveriesForVehicle(
      { brand, model },
      { limit: RECENT_DELIVERIES_FICHA_LIMIT },
    );

  if (deliveries.length === 0) return null;

  const list = (
    <ul
      data-ficha-recent-deliveries-list=""
      className="mt-4 grid grid-cols-2 gap-x-3.5 gap-y-5 sm:gap-x-5 sm:gap-y-6 lg:grid-cols-4"
    >
      {deliveries.map((item) => (
        <li key={item.id} data-recent-delivery-item="" className="min-w-0">
          <RecentDeliveryCard
            item={item}
            sizes={RECENT_DELIVERIES_GRID_SIZES}
            isEager={false}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <section
      aria-labelledby="entregas-modelo-heading"
      data-ficha-model-deliveries=""
      className="mt-10 border-t border-white/10 pt-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-brand-light">
            Entregas reais
          </p>
          <h2
            id="entregas-modelo-heading"
            className="mt-1 font-display text-xl font-bold tracking-tight text-cream sm:text-2xl"
          >
            Entregas de {displayLabel} pela Garagem
          </h2>
        </div>
        <Link
          href="/vendidos"
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1.5 font-display text-sm font-semibold uppercase tracking-wide text-brand-light transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream"
        >
          Ver todas as entregas
          <IconArrowRight className="h-4 w-4" />
        </Link>
      </div>
      {maybeWrapVideoScope(deliveries, list)}
    </section>
  );
}
