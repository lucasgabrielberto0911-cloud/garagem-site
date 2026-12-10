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
  getAdminSalesSellerOptions,
  getAdminSalesTotals,
  parseSalesPeriod,
} from "@/lib/admin-vehicles";
import { getSession } from "@/lib/auth";
import {
  normalizeSalesQuery,
  parseSalesLowPriceFilter,
  parseSalesPaymentFilter,
  parseSalesSellerFilter,
} from "@/lib/admin-sales-search";
import { DashboardSalesGoal } from "@/components/admin/DashboardSalesGoal";
import { computeMonthlyGoalAndLeaderboard } from "@/lib/sales-goals";

export const dynamic = "force-dynamic";

function formatKpiMoney(value: number): string {
  const full = formatCurrencyBRL(value);
  return full.endsWith(",00") ? full.slice(0, -3) : full;
}

export default async function VendasPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string | string[];
    vehicle?: string | string[];
    q?: string | string[];
    payment?: string | string[];
    seller?: string | string[];
    lowPrice?: string | string[];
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
  const payment = parseSalesPaymentFilter(first(params.payment));
  const seller = parseSalesSellerFilter(first(params.seller));
  const lowPrice = parseSalesLowPriceFilter(first(params.lowPrice));
  const hasExtraListFilters = Boolean(query || payment || seller || lowPrice);
  const now = new Date();

  const [list, totals, monthSales, sellerOptions] = await Promise.all([
    getAdminSalesPage({
      page: 1,
      period,
      q: query,
      payment,
      seller,
      lowPrice,
      id: saleId,
    }),
    getAdminSalesTotals(period),
    getAdminMonthSalesForGoal(now),
    getAdminSalesSellerOptions(period, now),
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
            Indicadores do período:{" "}
            <span className="font-medium text-cream">{label}</span>
            {hasExtraListFilters
              ? " (busca e filtros abaixo aplicam apenas à lista e ao CSV)"
              : ""}{" "}
            · Consignados entram no faturamento sem lucro.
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
            value={formatKpiMoney(revenue)}
            tone={revenue > 0 ? "success" : "default"}
          />
          <StatCard
            label="Ticket médio"
            value={count > 0 ? formatKpiMoney(revenue / count) : "—"}
          />
          <StatCard
            label="Lucro apurado"
            value={knownProfitCount ? formatKpiMoney(knownProfit) : "—"}
            hint={`${knownProfitCount} com compra · ${totals.incomplete} sem compra`}
          />
        </div>
      </section>

      <DashboardSalesGoal
        salesGoal={salesGoal}
        leaderboard={leaderboard}
        monthLabel={businessMonthLabel(now)}
        listPeriod={period}
        listScopeLabel={label}
      />

      <SalesManager
        key={`${period}:${query}:${payment}:${seller}:${lowPrice ? "1" : "0"}:${saleId ?? ""}:${initialOpenContract ? "1" : "0"}`}
        query={query}
        paymentFilter={payment}
        sellerFilter={seller}
        onlyLowPrice={lowPrice}
        sellerOptions={sellerOptions.sellers}
        hasUnassignedSellers={sellerOptions.hasUnassigned}
        initialSaleId={saleId}
        initialOpenContract={initialOpenContract}
        sales={list.sales}
        salesTotal={list.total}
        pageSize={list.pageSize}
        period={period}
        periodRevenue={revenue}
        reviewCount={totals.reviewCount}
      />
    </div>
  );
}
