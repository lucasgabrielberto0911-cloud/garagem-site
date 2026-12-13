import { redirect } from "next/navigation";
import { RepasseManager } from "@/components/admin/RepasseManager";
import { AdminPageHeader, StatCard } from "@/components/admin/ui";
import { formatAdminMoney } from "@/lib/admin-money";
import {
  getAdminRepassePage,
  getAdminRepasseTotals,
} from "@/lib/admin-repasse";
import { parseSalesPeriod } from "@/lib/admin-vehicles";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

function formatKpiMoney(value: number): string {
  const full = formatAdminMoney(value);
  return full.endsWith(",00") ? full.slice(0, -3) : full;
}

export default async function RepassePage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string | string[];
    q?: string | string[];
    page?: string | string[];
    novo?: string | string[];
  }>;
}) {
  const session = await getSession();
  if (!session) redirect("/admin/login");

  const params = await searchParams;
  const first = (value?: string | string[]) =>
    Array.isArray(value) ? value[0] : value;

  const period = parseSalesPeriod(first(params.period));
  const query = (first(params.q) ?? "").trim();
  const pageRaw = Number(first(params.page));
  const page =
    Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.trunc(pageRaw) : 1;
  const novoParam = first(params.novo);
  const initialNewOpen =
    novoParam !== undefined &&
    novoParam !== "0" &&
    novoParam.toLowerCase() !== "false";

  const [list, totals] = await Promise.all([
    getAdminRepassePage({ page, period, q: query }),
    getAdminRepasseTotals(period),
  ]);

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
        title="Repasse"
        subtitle="Vendas de repasse abaixo do valor de mercado, com contrato próprio sem garantia (garantia zero) e totalmente isoladas do site, catálogo e placar de vendas."
      />

      <section aria-label="Indicadores de repasse" className="space-y-2.5">
        <p className="text-xs text-muted">
          Resumo exclusivo de repasses ({label.toLowerCase()}) · Não entra no estoque
          público, metas, ranking ou lucro da loja.
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          <StatCard label="Repasses registrados" value={totals.count} />
          <StatCard
            label={`Volume de repasse (${label.toLowerCase()})`}
            value={formatKpiMoney(totals.revenue)}
            tone={totals.revenue > 0 ? "success" : "default"}
          />
          <StatCard
            label="Ticket médio de repasse"
            value={
              totals.count > 0
                ? formatKpiMoney(totals.revenue / totals.count)
                : "—"
            }
          />
        </div>
      </section>

      <RepasseManager
        items={list.items}
        total={list.total}
        page={list.page}
        pageSize={list.pageSize}
        period={period}
        query={query}
        initialNewOpen={initialNewOpen}
      />
    </div>
  );
}
