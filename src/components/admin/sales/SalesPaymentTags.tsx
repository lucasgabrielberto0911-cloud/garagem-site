"use client";

import { IconChevronDown } from "@/components/admin/icons";
import { parseSalePaymentChips } from "@/lib/sales-payment-chips";

type SalesPaymentTagsProps = {
  paymentMethod: string;
  missingContract?: boolean;
  extraNotes?: string;
  detailsId: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
};

export function SalesPaymentTags({
  paymentMethod,
  missingContract = false,
  extraNotes = "",
  detailsId,
  isExpanded,
  onToggleExpand,
}: SalesPaymentTagsProps) {
  const parsed = parseSalePaymentChips(paymentMethod);
  const canExpand = parsed.hasExpandableDetails || Boolean(extraNotes);

  return (
    <div className="min-w-0 space-y-1.5" title={parsed.fullText || undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        {parsed.visibleChips.map((chip) => (
          <span
            key={chip.key}
            data-payment-chip="true"
            className="inline-flex max-w-full items-center truncate border border-white/15 bg-white/[0.06] px-2 py-0.5 text-xs leading-snug text-cream/90"
            title={chip.rawSegment}
          >
            {chip.chipText}
          </span>
        ))}
        {parsed.overflowCount > 0 ? (
          <span
            data-payment-chip-overflow="true"
            className="inline-flex items-center border border-white/20 bg-white/10 px-2 py-0.5 text-xs font-medium text-cream"
            title={parsed.fullText}
          >
            +{parsed.overflowCount}
          </span>
        ) : null}
        {missingContract ? (
          <span className="inline-flex items-center border border-brand/50 bg-brand/15 px-2 py-0.5 text-xs font-medium text-red-300">
            Sem contrato
          </span>
        ) : null}
      </div>

      {canExpand ? (
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          aria-controls={detailsId}
          className="-my-1.5 inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-cream/75 transition touch-manipulation hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-[32px]"
        >
          <span>{isExpanded ? "Ocultar detalhes" : "Detalhes"}</span>
          <IconChevronDown
            className={`h-3.5 w-3.5 transition ${isExpanded ? "rotate-180" : ""}`}
          />
        </button>
      ) : null}
    </div>
  );
}
