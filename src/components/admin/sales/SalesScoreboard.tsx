"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formatCurrencyBRL } from "@/lib/format";
import type { MonthlyGoalProgress, SalesLeaderboard } from "@/lib/sales-goals";
import { Badge } from "@/components/admin/ui";
import { IconChevronDown } from "@/components/admin/icons";

type SalesScoreboardProps = {
  salesGoal: MonthlyGoalProgress;
  leaderboard: SalesLeaderboard;
  monthLabel?: string;
  listPeriod?: string;
  listScopeLabel?: string;
};

export function SalesScoreboard({
  salesGoal,
  leaderboard,
  monthLabel,
  listPeriod,
  listScopeLabel,
}: SalesScoreboardProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const panelId = useId();
  const isListFilteredOutOfMonth = Boolean(listPeriod && listPeriod !== "month");
  const scopeTitle = monthLabel
    ? `Meta & Placar · Mês atual (${monthLabel})`
    : "Meta & Placar · Mês atual";

  return (
    <section
      aria-label="Meta do mês e placar de vendas"
      data-testid="sales-scoreboard"
      className="border border-white/10 bg-ink p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-white/10 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-cream sm:text-lg">
            {scopeTitle}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {isListFilteredOutOfMonth && listScopeLabel
              ? `Sempre mostra o mês atual, independente do filtro da lista (indicadores e lista: ${listScopeLabel}).`
              : "Unidades, faturamento e comissões do mês atual."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {salesGoal.isGoalReached ? (
            <Badge tone="success">Meta atingida</Badge>
          ) : (
            <Badge tone="brand">
              {salesGoal.daysRemaining} dia(s) restante(s)
            </Badge>
          )}
          {isListFilteredOutOfMonth ? (
            <Link
              href="/admin/vendas?period=month"
              className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-red-400 touch-manipulation hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Ver só mês atual
            </Link>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Barras de meta: lado a lado em sm+ */}
        <div className="space-y-4 lg:col-span-7">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {/* 1. Meta em unidades */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-display font-semibold uppercase tracking-wider text-cream">
                  Veículos
                </span>
                <span
                  className="font-medium tabular-nums text-cream"
                  data-testid="sales-goal-units"
                >
                  {salesGoal.monthCount} de {salesGoal.goalUnits} (
                  {salesGoal.unitsPercent}%)
                </span>
              </div>
              <div
                aria-hidden="true"
                className="h-2 w-full overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className="h-full bg-brand transition-all"
                  style={{ width: `${Math.min(100, salesGoal.unitsPercent)}%` }}
                />
              </div>
              <p className="text-xs text-muted">
                {salesGoal.unitsRemaining > 0
                  ? `Faltam ${salesGoal.unitsRemaining} · ritmo ${salesGoal.paceNeededPerDay}/dia`
                  : "Meta de unidades superada neste mês."}
              </p>
            </div>

            {/* 2. Meta em faturamento */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-display font-semibold uppercase tracking-wider text-cream">
                  Faturamento
                </span>
                <span
                  className="font-medium tabular-nums text-cream"
                  data-testid="sales-goal-revenue"
                >
                  {formatCurrencyBRL(salesGoal.monthRevenue)} ({salesGoal.revenuePercent}%)
                </span>
              </div>
              <div
                aria-hidden="true"
                className="h-2 w-full overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className="h-full bg-brand transition-all"
                  style={{ width: `${Math.min(100, salesGoal.revenuePercent)}%` }}
                />
              </div>
              <p className="text-xs text-muted">
                {salesGoal.revenueRemaining > 0
                  ? `Meta ${formatCurrencyBRL(salesGoal.goalRevenue)} · faltam ${formatCurrencyBRL(salesGoal.revenueRemaining)}`
                  : `Meta de ${formatCurrencyBRL(salesGoal.goalRevenue)} atingida.`}
              </p>
            </div>
          </div>

          <div className="border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="text-muted">Comissões acumuladas no mês:</span>
              <span
                className="font-display text-sm font-semibold tabular-nums text-cream"
                data-testid="sales-total-commission"
              >
                {formatCurrencyBRL(leaderboard.totalCommission)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Comissão informada na venda ou 1,5% padrão quando há vendedor identificado. Sem vendedor e sem comissão informada = R$ 0; comissão informada sem vendedor aparece em &ldquo;Sem vendedor&rdquo; e entra no total.
            </p>
          </div>
        </div>

        {/* Placar de vendedores: DOM único (colapsável no mobile, sempre visível em lg+) */}
        <div className="lg:col-span-5">
          <div className="border border-white/10 bg-asphalt/60">
            <button
              type="button"
              onClick={() => setMobileOpen((current) => !current)}
              aria-expanded={mobileOpen}
              aria-controls={panelId}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left font-display text-xs font-semibold uppercase tracking-wider text-cream touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:hidden"
            >
              <span className="min-w-0 truncate">
                Placar do mês · {leaderboard.leaderboard.length} vendedor(es)
                {leaderboard.unassigned.count > 0
                  ? ` · ${leaderboard.unassigned.count} sem vendedor`
                  : ""}
              </span>
              <IconChevronDown
                className={`h-4 w-4 shrink-0 text-muted transition ${mobileOpen ? "rotate-180" : ""}`}
              />
            </button>

            <div className="hidden items-center justify-between border-b border-white/10 px-3.5 py-2.5 text-xs lg:flex">
              <span className="font-display font-semibold uppercase tracking-wider text-cream">
                Placar do mês
              </span>
              <span className="text-muted">
                {leaderboard.leaderboard.length} vendedor(es)
              </span>
            </div>

            <div
              id={panelId}
              className={`${mobileOpen ? "block border-t border-white/10" : "hidden"} px-3.5 py-3 lg:block lg:border-t-0`}
            >
              {leaderboard.totalCount === 0 ? (
                <p className="text-xs text-muted">
                  Nenhuma venda registrada no mês atual.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {leaderboard.leaderboard.length === 0 ? (
                    <p className="text-xs text-muted">
                      Nenhuma venda com vendedor informado neste mês.
                    </p>
                  ) : (
                    <ul
                      className="space-y-2"
                      aria-label="Ranking de vendedores do mês"
                    >
                      {leaderboard.leaderboard.map((item, index) => (
                        <li
                          key={item.seller}
                          className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-white/5 pb-1.5 text-xs last:border-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                index === 0
                                  ? "bg-brand text-cream"
                                  : "bg-white/10 text-muted"
                              }`}
                            >
                              {index + 1}
                            </span>
                            <span className="truncate font-medium text-cream">
                              {item.seller}
                            </span>
                          </div>
                          <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-right tabular-nums">
                            <span className="text-muted">
                              {item.count} venda(s)
                            </span>
                            <span className="font-semibold text-cream">
                              {formatCurrencyBRL(item.revenue)}
                            </span>
                            <span
                              className="text-xs text-cream/80"
                              title="Comissão acumulada do vendedor no mês"
                            >
                              +{formatCurrencyBRL(item.commission)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {leaderboard.unassigned.count > 0 ? (
                    <div
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-white/10 pt-2 text-xs text-muted"
                      data-testid="sales-unassigned-summary"
                    >
                      <span>Sem vendedor</span>
                      <span className="ml-auto flex flex-wrap items-center justify-end gap-x-2.5 tabular-nums">
                        <span>{leaderboard.unassigned.count} venda(s)</span>
                        <span className="text-cream/85">
                          {formatCurrencyBRL(leaderboard.unassigned.revenue)}
                        </span>
                        {leaderboard.unassigned.commission > 0 ? (
                          <span title="Comissão informada manualmente sem vendedor">
                            +{formatCurrencyBRL(leaderboard.unassigned.commission)}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
