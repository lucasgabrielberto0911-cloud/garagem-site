import Link from "next/link";
import { formatCurrencyBRL } from "@/lib/format";
import type { MonthlyGoalProgress, SalesLeaderboard } from "@/lib/sales-goals";
import { Badge } from "@/components/admin/ui";
import { SalesScoreboard } from "@/components/admin/sales/SalesScoreboard";

export function DashboardSalesGoal({
  salesGoal,
  leaderboard,
  monthLabel,
  listPeriod,
  listScopeLabel,
}: {
  salesGoal: MonthlyGoalProgress;
  leaderboard?: SalesLeaderboard;
  monthLabel?: string;
  listPeriod?: string;
  listScopeLabel?: string;
}) {
  if (leaderboard) {
    return (
      <SalesScoreboard
        salesGoal={salesGoal}
        leaderboard={leaderboard}
        monthLabel={monthLabel}
        listPeriod={listPeriod}
        listScopeLabel={listScopeLabel}
      />
    );
  }

  return (
    <section
      aria-label="Meta do mês"
      className="border border-white/10 bg-ink p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-cream sm:text-lg">
            Vendas do mês × meta
          </h2>
          <p className="text-xs text-muted">
            Unidades e faturamento do mês atual
          </p>
        </div>
        <div className="flex items-center gap-2">
          {salesGoal.isGoalReached ? (
            <Badge tone="success">Meta atingida</Badge>
          ) : (
            <Badge tone="brand">
              {salesGoal.daysRemaining} dia(s) restante(s)
            </Badge>
          )}
          <Link
            href="/admin/vendas?period=month"
            className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-red-400 touch-manipulation hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Ver vendas
          </Link>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* 1. Meta em unidades */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-display font-semibold uppercase tracking-wider text-cream">
              Veículos vendidos
            </span>
            <span className="font-medium text-cream">
              {salesGoal.monthCount} de {salesGoal.goalUnits} carros (
              {salesGoal.unitsPercent}%)
            </span>
          </div>
          <div
            aria-hidden="true"
            className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="h-full bg-brand transition-all"
              style={{ width: `${Math.min(100, salesGoal.unitsPercent)}%` }}
            />
          </div>
          <p className="text-xs text-muted">
            {salesGoal.unitsRemaining > 0
              ? `Faltam ${salesGoal.unitsRemaining} veículo(s) para a meta · Ritmo sugerido: ${salesGoal.paceNeededPerDay}/dia`
              : "Parabéns! Meta de unidades superada neste mês."}
          </p>
        </div>

        {/* 2. Meta em faturamento */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-display font-semibold uppercase tracking-wider text-cream">
              Faturamento
            </span>
            <span className="font-medium text-cream">
              {formatCurrencyBRL(salesGoal.monthRevenue)} de{" "}
              {formatCurrencyBRL(salesGoal.goalRevenue)} (
              {salesGoal.revenuePercent}%)
            </span>
          </div>
          <div
            aria-hidden="true"
            className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="h-full bg-brand transition-all"
              style={{ width: `${Math.min(100, salesGoal.revenuePercent)}%` }}
            />
          </div>
          <p className="text-xs text-muted">
            {salesGoal.revenueRemaining > 0
              ? `Faltam ${formatCurrencyBRL(salesGoal.revenueRemaining)} em vendas`
              : "Meta financeira do mês atingida."}
          </p>
        </div>
      </div>
    </section>
  );
}
