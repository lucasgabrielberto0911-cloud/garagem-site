import { formatAdminMoney as formatCurrencyBRL } from "@/lib/admin-money";
import { businessMonthLabel } from "@/lib/admin-date";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SalesManager } from "@/components/admin/SalesManager";
import {
  AdminPageHeader,
  StatCard,
  adminStatGrid,
} from "@/components/admin/ui";
import {
  getAdminMonthSalesForGoal,
  getAdminSalesPage,
  getAdminSalesTotals,
  parseSalesPeriod,
} from "@/lib/admin-vehicles";
import { getSession } from "@/lib/auth";
import { normalizeSalesQuery } from "@/lib/admin-sales-search";
import { DashboardSalesGoal } from "@/components/admin/DashboardSalesGoal";
import { computeMonthlyGoalAndLeaderboard } from "@/lib/sales-goals";

export const dynamic = "force-dynamic";

export default async function VendasPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string | string[];
    vehicle?: string | string[];
    q?: string | string[];
    venda?: string | string[];
    contrato?: string | string[];
  }>;
}) {
  const session = await getSession();
  if (!session) redirect("/admin/login");

  const params = await searchParams;
  const first = (value?: string | string[]) =>
    Array.isArray(value) ? value[0] : value;
  const periodParam = first(params.period);
  const vehicleId = first(params.vehicle);
  const saleId = first(params.venda);
  const contratoParam = first(params.contrato);
  const initialOpenContract =
    contratoParam !== undefined &&
    contratoParam !== "0" &&
    contratoParam.toLowerCase() !== "false";
  if (vehicleId && !saleId)
    redirect(`/admin/vendas/nova?veiculo=${encodeURIComponent(vehicleId)}`);
  const query = normalizeSalesQuery(first(params.q));
  const period = parseSalesPeriod(periodParam);
  const now = new Date();

  const [list, totals, monthSales] = await Promise.all([
    getAdminSalesPage({ page: 1, period, q: query, id: saleId }),
    getAdminSalesTotals(period),
    getAdminMonthSalesForGoal(now),
  ]);

  const { salesGoal, leaderboard } = computeMonthlyGoalAndLeaderboard(
    monthSales,
    { now },
  );
  const revenue = totals.revenue;
  const count = totals.count;
  const knownProfit = totals.profit;
  const knownProfitCount = totals.profitCount;
  const label =
    period === "all"
      ? "Todo o período"
      : period === "month"
        ? "Mês atual"
        : period === "year"
          ? "Ano atual"
          : `Últimos ${period} dias`;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Vendas"
        subtitle="Acompanhe vendas, margens e documentos. Para vender um carro do estoque, use Iniciar venda."
      />

      <section aria-label="Indicadores do período" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <p>
            Período dos indicadores:{" "}
            <span className="font-medium text-cream">{label}</span>
            {query ? " (busca filtra apenas a lista e o CSV)" : ""} · Consignados entram no faturamento sem lucro.
          </p>
          {saleId ? (
            <Link
              href="/admin/vendas"
              className="inline-flex min-h-[44px] items-center text-xs font-medium text-cream underline underline-offset-4 hover:text-brand"
            >
              Voltar a todas as vendas
            </Link>
          ) : null}
        </div>
        <div className={adminStatGrid}>
          <StatCard label="Vendas registradas" value={count} />
          <StatCard
            label={`Faturamento (${label.toLowerCase()})`}
            value={formatCurrencyBRL(revenue)}
            tone={revenue > 0 ? "success" : "default"}
          />
          <StatCard
            label="Ticket médio"
            value={count > 0 ? formatCurrencyBRL(revenue / count) : "—"}
          />
          <StatCard
            label="Lucro apurado"
            value={knownProfitCount ? formatCurrencyBRL(knownProfit) : "—"}
            hint={`${knownProfitCount} com compra · ${totals.incomplete} sem compra`}
          />
        </div>
      </section>

      {totals.reviewCount > 0 ? (
        <p
          role="status"
          className="border border-brand/40 bg-brand/10 p-4 text-sm"
        >
          {totals.reviewCount} venda(s) abaixo de R$ 1.000 neste período.
          Confira os lançamentos; nenhum valor foi alterado automaticamente.
        </p>
      ) : null}

      <DashboardSalesGoal
        salesGoal={salesGoal}
        leaderboard={leaderboard}
        monthLabel={businessMonthLabel(now)}
        listPeriod={period}
        listScopeLabel={label}
      />

      <SalesManager
        key={`${period}:${query}:${saleId ?? ""}:${initialOpenContract ? "1" : "0"}`}
        query={query}
        initialSaleId={saleId}
        initialOpenContract={initialOpenContract}
        sales={list.sales}
        salesTotal={list.total}
        pageSize={list.pageSize}
        period={period}
        periodRevenue={revenue}
      />
    </div>
  );
}
