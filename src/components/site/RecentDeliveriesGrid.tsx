"use client";

import { useState } from "react";
import { RecentDeliveryCard } from "@/components/site/RecentDeliveryCard";
import { RecentDeliveryVideoScope } from "@/components/site/RecentDeliveryVideoDialog";
import {
  RECENT_DELIVERIES_EAGER_COUNT,
  RECENT_DELIVERIES_GRID_SIZES,
  RECENT_DELIVERIES_PAGE_SIZE,
  formatRecentDeliveriesLoadedAnnouncement,
  type RecentDeliveryCardItem,
} from "@/lib/vendidos-recentes";

export function RecentDeliveriesGrid({
  items,
  pageSize = RECENT_DELIVERIES_PAGE_SIZE,
  eagerCount = RECENT_DELIVERIES_EAGER_COUNT,
}: {
  items: readonly RecentDeliveryCardItem[];
  pageSize?: number;
  eagerCount?: number;
}) {
  const safePageSize = Math.max(1, Math.trunc(pageSize));
  const [visibleCount, setVisibleCount] = useState(() =>
    Math.min(safePageSize, items.length),
  );
  const [animatedFrom, setAnimatedFrom] = useState(items.length);
  const [announcement, setAnnouncement] = useState<{
    added: number;
    seq: number;
  } | null>(null);

  const visibleItems = items.slice(0, visibleCount);
  const hasMore = visibleItems.length < items.length;
  const hasAnyVideo = items.some((item) => item.video !== null);

  const content = (
    <div>
      <ul
        data-recent-deliveries-grid=""
        className="grid grid-cols-2 gap-x-3.5 gap-y-6 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-9"
      >
        {visibleItems.map((item, index) => {
          const isNewBatch = index >= animatedFrom;
          const isEager = !isNewBatch && index < eagerCount;

          return (
            <li
              key={item.id}
              data-recent-delivery-item=""
              className={`min-w-0${isNewBatch ? " animate-fade-in-scale motion-reduce:animate-none" : ""}`}
              style={
                isNewBatch
                  ? {
                      animationDelay: `${Math.min((index - animatedFrom) * 20, 240)}ms`,
                    }
                  : undefined
              }
            >
              <RecentDeliveryCard
                item={item}
                sizes={RECENT_DELIVERIES_GRID_SIZES}
                isEager={isEager}
                isFirst={index === 0 && eagerCount > 0}
              />
            </li>
          );
        })}
      </ul>

      <p
        aria-live="polite"
        aria-atomic="true"
        data-recent-deliveries-status=""
        className="sr-only"
      >
        {announcement ? (
          <span key={announcement.seq}>
            {formatRecentDeliveriesLoadedAnnouncement(announcement.added)}
          </span>
        ) : null}
      </p>

      {hasMore ? (
        <div className="mt-8 flex justify-center sm:mt-10">
          <button
            type="button"
            onClick={() => {
              const nextCount = Math.min(
                items.length,
                visibleCount + safePageSize,
              );
              const added = nextCount - visibleCount;
              setAnimatedFrom(visibleCount);
              setVisibleCount(nextCount);
              if (added > 0) {
                setAnnouncement((prev) => ({
                  added,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              }
            }}
            className="inline-flex min-h-[56px] w-full items-center justify-center rounded-md bg-brand px-10 py-4 font-display text-base font-bold uppercase tracking-wide text-white shadow-[0_12px_28px_-8px_rgba(217,21,25,0.5)] transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt active:bg-brand-dark touch-manipulation motion-reduce:transition-none sm:w-auto sm:min-w-[260px]"
          >
            Ver mais entregas
          </button>
        </div>
      ) : null}
    </div>
  );

  return hasAnyVideo ? (
    <RecentDeliveryVideoScope>{content}</RecentDeliveryVideoScope>
  ) : (
    content
  );
}
