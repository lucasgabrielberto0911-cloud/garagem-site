"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formatAdminMoney as formatCurrencyBRL } from "@/lib/admin-money";
import { UNASSIGNED_SELLER_FILTER } from "@/lib/admin-sales-search";
import {
  IconAlert,
  IconChevronDown,
  IconDownload,
  IconPlus,
} from "@/components/admin/icons";
import { btn, inputClass } from "@/components/admin/ui";

export { UNASSIGNED_SELLER_FILTER };

export type SalesToolbarPeriod = "all" | "month" | "30" | "90" | "year";

type PeriodOption = {
  readonly value: SalesToolbarPeriod;
  readonly label: string;
};

type SalesToolbarProps = {
  period: SalesToolbarPeriod;
  periods: readonly PeriodOption[];
  onPeriodChange: (next: SalesToolbarPeriod) => void;
  paymentFilter: string;
  paymentMethods: readonly string[];
  onPaymentFilterChange: (next: string) => void;
  sellerFilter: string;
  sellerOptions: string[];
  hasUnassignedSellers: boolean;
  onSellerFilterChange: (next: string) => void;
  onlyLowPrice: boolean;
  reviewCount: number;
  onToggleLowPrice: () => void;
  term: string;
  query: string;
  onTermChange: (next: string) => void;
  onSearchSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onClearQuery: () => void;
  onClearAllFilters: () => void;
  showClearButton?: boolean;
  total: number;
  periodRevenue: number;
  exporting: boolean;
  onExportCsv: () => void;
  onOpenHistoricalForm: () => void;
};

export function SalesToolbar({
  period,
  periods,
  onPeriodChange,
  paymentFilter,
  paymentMethods,
  onPaymentFilterChange,
  sellerFilter,
  sellerOptions,
  hasUnassignedSellers,
  onSellerFilterChange,
  onlyLowPrice,
  reviewCount,
  onToggleLowPrice,
  term,
  query,
  onTermChange,
  onSearchSubmit,
  onClearQuery,
  onClearAllFilters,
  showClearButton = true,
  total,
  periodRevenue,
  exporting,
  onExportCsv,
  onOpenHistoricalForm,
}: SalesToolbarProps) {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const filtersPanelId = useId();
  const periodLabel =
    periods.find((item) => item.value === period)?.label ?? "Todo o período";

  function focusControlOrSearch(controlId: string) {
    if (typeof document === "undefined") return;
    const target = document.getElementById(controlId) as HTMLElement | null;
    if (target && target.offsetParent !== null) {
      target.focus({ preventScroll: true });
      return;
    }
    document.getElementById("sales-search")?.focus({ preventScroll: true });
  }

  const activeFilters: Array<{ key: string; label: string; onRemove: () => void }> =
    [];
  if (period !== "all") {
    activeFilters.push({
      key: "period",
      label: `Período: ${periodLabel}`,
      onRemove: () => {
        focusControlOrSearch("sales-filter-period");
        onPeriodChange("all");
      },
    });
  }
  if (query) {
    activeFilters.push({
      key: "query",
      label: `Busca: “${query}”`,
      onRemove: () => {
        focusControlOrSearch("sales-search");
        onClearQuery();
      },
    });
  }
  if (paymentFilter) {
    activeFilters.push({
      key: "payment",
      label: `Pagamento: ${paymentFilter}`,
      onRemove: () => {
        focusControlOrSearch("sales-filter-payment");
        onPaymentFilterChange("");
      },
    });
  }
  if (sellerFilter) {
    activeFilters.push({
      key: "seller",
      label: `Vendedor: ${
        sellerFilter === UNASSIGNED_SELLER_FILTER ? "Sem vendedor" : sellerFilter
      }`,
      onRemove: () => {
        focusControlOrSearch("sales-filter-seller");
        onSellerFilterChange("");
      },
    });
  }
  if (onlyLowPrice) {
    activeFilters.push({
      key: "lowPrice",
      label: "Abaixo de R$ 1.000",
      onRemove: () => {
        focusControlOrSearch("sales-search");
        onToggleLowPrice();
      },
    });
  }

  const hasExtraFilter = Boolean(
    query || paymentFilter || sellerFilter || onlyLowPrice,
  );
  const activeFilterCount = activeFilters.length;
  const hasCustomSellerOption = Boolean(
    sellerFilter &&
      sellerFilter !== UNASSIGNED_SELLER_FILTER &&
      !sellerOptions.includes(sellerFilter),
  );
  const showSellerSelect =
    sellerOptions.length > 0 || hasUnassignedSellers || Boolean(sellerFilter);

  return (
    <section
      aria-label="Ações e filtros de vendas"
      className="space-y-3 border border-white/10 bg-ink/60 p-3.5 sm:p-4"
    >
      {/* Aviso discreto de revisão (< R$ 1.000), rebaixado para não bloquear Meta & Placar */}
      {reviewCount > 0 ? (
        <div
          role="status"
          data-testid="sales-low-price-notice"
          className="flex flex-wrap items-center justify-between gap-2 border border-brand/35 bg-asphalt/80 px-3 py-2 text-xs text-cream/90"
        >
          <span className="flex min-w-0 items-center gap-2">
            <IconAlert className="h-4 w-4 shrink-0 text-red-400" />
            <span>
              {reviewCount} venda(s) abaixo de R$ 1.000 neste período. Confira os
              lançamentos.
            </span>
          </span>
          <button
            type="button"
            onClick={onToggleLowPrice}
            aria-pressed={onlyLowPrice}
            className="inline-flex min-h-[44px] shrink-0 items-center px-2.5 text-xs font-semibold text-red-400 underline underline-offset-4 transition touch-manipulation hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-[32px]"
          >
            {onlyLowPrice ? "Ver todas" : "Ver abaixo de R$ 1.000"}
          </button>
        </div>
      ) : null}

      {/* Linha 1: Busca + CTA principal (+ Iniciar venda) + secundário (Registrar venda histórica) */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-2 sm:flex-row lg:order-2 lg:shrink-0">
          <Link
            href="/admin/vendas/nova"
            className={`${btn.primary} w-full sm:w-auto`}
          >
            <IconPlus className="h-4 w-4" />
            Iniciar venda
          </Link>
          <button
            type="button"
            onClick={onOpenHistoricalForm}
            className={`${btn.outline} w-full sm:w-auto`}
          >
            Registrar venda histórica
          </button>
        </div>

        <form
          onSubmit={onSearchSubmit}
          className="flex min-w-0 flex-1 gap-2 lg:order-1"
          role="search"
        >
          <label htmlFor="sales-search" className="sr-only">
            Buscar venda
          </label>
          <input
            id="sales-search"
            name="q"
            type="search"
            maxLength={120}
            value={term}
            onChange={(event) => onTermChange(event.target.value)}
            placeholder="Buscar por cliente, carro ou placa"
            className={`${inputClass} min-w-0 flex-1`}
          />
          <button type="submit" className={`${btn.outline} shrink-0`}>
            Buscar
          </button>
        </form>
      </div>

      {/* Linha 2: Filtros (recolhível no mobile, grade alinhada em md+) */}
      <div className="space-y-2.5 border-t border-white/10 pt-3">
        <div className="flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((current) => !current)}
            aria-expanded={mobileFiltersOpen}
            aria-controls={filtersPanelId}
            className={`${btn.outline} w-full justify-between px-3 text-xs uppercase tracking-wider`}
          >
            <span>
              Filtros
              {activeFilterCount > 0 ? ` (${activeFilterCount} ativo(s))` : ""}
            </span>
            <IconChevronDown
              className={`h-4 w-4 shrink-0 transition ${mobileFiltersOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        <div
          id={filtersPanelId}
          className={`${mobileFiltersOpen ? "grid" : "hidden"} grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid md:grid-cols-3`}
        >
          <div className="space-y-1">
            <label
              htmlFor="sales-filter-period"
              className="block text-xs font-medium text-muted"
            >
              Período
            </label>
            <select
              id="sales-filter-period"
              value={period}
              onChange={(event) =>
                onPeriodChange(event.target.value as SalesToolbarPeriod)
              }
              className={inputClass}
              aria-label="Filtrar por período"
            >
              {periods.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="sales-filter-payment"
              className="block text-xs font-medium text-muted"
            >
              Forma de pagamento
            </label>
            <select
              id="sales-filter-payment"
              value={paymentFilter}
              onChange={(event) => onPaymentFilterChange(event.target.value)}
              className={inputClass}
              aria-label="Filtrar por forma de pagamento"
            >
              <option value="">Todas as formas</option>
              {paymentMethods.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </div>

          {showSellerSelect ? (
            <div className="space-y-1 sm:col-span-2 md:col-span-1">
              <label
                htmlFor="sales-filter-seller"
                className="block text-xs font-medium text-muted"
              >
                Vendedor
              </label>
              <select
                id="sales-filter-seller"
                value={sellerFilter}
                onChange={(event) => onSellerFilterChange(event.target.value)}
                className={inputClass}
                aria-label="Filtrar por vendedor"
              >
                <option value="">Todos os vendedores</option>
                {sellerOptions.map((seller) => (
                  <option key={seller} value={seller}>
                    {seller}
                  </option>
                ))}
                {hasCustomSellerOption ? (
                  <option value={sellerFilter}>{sellerFilter}</option>
                ) : null}
                {hasUnassignedSellers ||
                sellerFilter === UNASSIGNED_SELLER_FILTER ? (
                  <option value={UNASSIGNED_SELLER_FILTER}>Sem vendedor</option>
                ) : null}
              </select>
            </div>
          ) : null}
        </div>
      </div>

      {/* Linha 3: Contagem real do servidor, chips de filtros ativos, Limpar filtros e Exportar CSV */}
      <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-cream" data-testid="sales-result-count">
            {total} {hasExtraFilter ? "venda(s) encontrada(s)" : "venda(s)"}
          </span>
          {period !== "all" && !hasExtraFilter ? (
            <span className="tabular-nums text-muted">
              · {formatCurrencyBRL(periodRevenue)}
            </span>
          ) : null}

          {activeFilters.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              title={`Remover filtro: ${chip.label}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs text-cream/90 transition touch-manipulation hover:border-brand hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-[32px] lg:px-2.5 lg:py-1"
            >
              <span>{chip.label}</span>
              <span aria-hidden="true" className="text-muted">
                ×
              </span>
            </button>
          ))}

          {activeFilterCount > 0 && showClearButton ? (
            <button
              type="button"
              onClick={onClearAllFilters}
              className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-red-400 underline underline-offset-4 transition touch-manipulation hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-[32px]"
            >
              Limpar filtros
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          disabled={total === 0 || exporting}
          className={`${btn.ghost} w-full justify-center border border-white/15 px-3 text-cream hover:border-white/30 sm:w-auto`}
        >
          <IconDownload className="h-4 w-4" />
          {exporting ? "Preparando CSV…" : "Exportar CSV do filtro"}
        </button>
      </div>
    </section>
  );
}
