"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RepasseForm, type RepasseFormMode } from "@/components/admin/RepasseForm";
import { btn, Card, inputClass } from "@/components/admin/ui";
import { useConfirmDialog } from "@/components/admin/useConfirmDialog";
import type {
  AdminRepasseDetail,
  AdminRepasseListItem,
} from "@/lib/admin-repasse";
import { adminDate } from "@/lib/admin-date";
import { formatAdminMoney } from "@/lib/admin-money";
import type { SalesPeriod } from "@/lib/admin-vehicles";
import { formatPlateDisplay } from "@/lib/format";
import {
  REPASSE_CONTRACT_KIND,
  repasseBuyerProfileLabel,
} from "@/lib/repasse";
import { extractPublicSaleNotes } from "@/lib/sales-goals";
import { commercialDocumentKindLabel } from "@/lib/sold-vehicle-view";
import {
  deleteRepasse,
  getRepasseDetailAction,
  type RepasseActionResult,
} from "@/app/admin/repasse/actions";

const PERIODS: Array<{ id: SalesPeriod; label: string }> = [
  { id: "all", label: "Todo o período" },
  { id: "month", label: "Mês atual" },
  { id: "30", label: "30 dias" },
  { id: "90", label: "90 dias" },
  { id: "year", label: "Ano atual" },
];

type ActiveFormState =
  | { mode: "create"; detail: null }
  | { mode: "edit" | "reissue"; detail: AdminRepasseDetail };

type Props = {
  items: AdminRepasseListItem[];
  total: number;
  page: number;
  pageSize: number;
  period: SalesPeriod;
  query: string;
  initialNewOpen?: boolean;
};

export function RepasseManager({
  items,
  total,
  page,
  pageSize,
  period,
  query,
  initialNewOpen = false,
}: Props) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirmDialog();
  const [searchInput, setSearchInput] = useState(query);
  const [activeForm, setActiveForm] = useState<ActiveFormState | null>(
    initialNewOpen ? { mode: "create", detail: null } : null,
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<RepasseActionResult | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [pendingDelete, startDelete] = useTransition();

  function navigateFilters(next: { q?: string; period?: SalesPeriod; page?: number }) {
    const params = new URLSearchParams();
    const nextQ = (next.q ?? searchInput).trim();
    const nextPeriod = next.period ?? period;
    const nextPage = next.page ?? 1;
    if (nextQ) params.set("q", nextQ);
    if (nextPeriod && nextPeriod !== "all") params.set("period", nextPeriod);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    router.push(qs ? `/admin/repasse?${qs}` : "/admin/repasse");
  }

  async function openItemForm(id: string, mode: Extract<RepasseFormMode, "edit" | "reissue">) {
    setLoadingId(id);
    try {
      const detail = await getRepasseDetailAction(id);
      if (!detail) {
        toast.error("Não foi possível carregar este repasse.");
        return;
      }
      setActiveForm({ mode, detail });
      setExpandedId(id);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast.error("Erro ao carregar os detalhes do repasse.");
    } finally {
      setLoadingId(null);
    }
  }

  async function handleDelete(item: AdminRepasseListItem) {
    const ok = await confirm({
      title: "Excluir repasse?",
      description: `O repasse de ${item.vehicle.brand} ${item.vehicle.model} (${item.vehicle.plate ? formatPlateDisplay(item.vehicle.plate) : "sem placa"}) e os documentos vinculados serão removidos. Promissórias vinculadas voltam para “emitida”.`,
      confirmLabel: "Excluir repasse",
      danger: true,
    });
    if (!ok) return;
    startDelete(async () => {
      const res = await deleteRepasse(item.id, item.updatedAt);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      if (activeForm?.detail?.id === item.id) setActiveForm(null);
      if (expandedId === item.id) setExpandedId(null);
      router.refresh();
    });
  }

  function handleFormSuccess(result: RepasseActionResult) {
    setLastResult(result);
    setActiveForm(null);
    if (result.saleId) setExpandedId(result.saleId);
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      {confirmDialog}

      {/* Barra superior de ação e filtros */}
      <div className="flex flex-col gap-3 border border-white/15 bg-ink/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <form
            className="flex min-w-[220px] flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              navigateFilters({ q: searchInput, page: 1 });
            }}
          >
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar marca, modelo, placa ou comprador..."
              aria-label="Buscar repasses"
              className={inputClass}
            />
            <button type="submit" className={btn.outline}>
              Buscar
            </button>
          </form>
          <select
            aria-label="Filtrar período dos repasses"
            value={period}
            onChange={(e) =>
              navigateFilters({ period: e.target.value as SalesPeriod, page: 1 })
            }
            className={`${inputClass} w-auto min-w-[160px]`}
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() =>
            setActiveForm((prev) =>
              prev?.mode === "create" ? null : { mode: "create", detail: null },
            )
          }
          className={btn.primary}
          data-testid="new-repasse-btn"
        >
          {activeForm?.mode === "create" ? "Fechar formulário" : "+ Novo repasse"}
        </button>
      </div>

      {/* Feedback imediato com downloads do último contrato/recibo gerado */}
      {lastResult?.ok && lastResult.contractId ? (
        <div
          role="status"
          data-testid="repasse-success-banner"
          className="flex flex-wrap items-center justify-between gap-3 border border-emerald-500/40 bg-emerald-950/35 px-4 py-3 text-sm text-emerald-100"
        >
          <div>
            <p className="font-semibold">{lastResult.message}</p>
            <p className="text-xs text-emerald-200/80">
              Contrato de repasse nº {lastResult.contractNumber ?? "—"} pronto para
              impressão e assinatura.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/admin/documentos/${lastResult.contractId}?inline=1`}
              target="_blank"
              rel="noreferrer"
              className={btn.primary}
            >
              Abrir contrato (PDF)
            </a>
            <a
              href={`/api/admin/documentos/${lastResult.contractId}`}
              className={btn.outline}
            >
              Baixar contrato
            </a>
            {lastResult.receiptId ? (
              <a
                href={`/api/admin/documentos/${lastResult.receiptId}?inline=1`}
                target="_blank"
                rel="noreferrer"
                className={btn.outline}
              >
                Abrir recibo de sinal (PDF)
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Formulário ativo (criar, editar ou reemitir) */}
      {activeForm ? (
        <RepasseForm
          key={`${activeForm.mode}:${activeForm.detail?.id ?? "new"}:${activeForm.detail?.updatedAt ?? ""}`}
          mode={activeForm.mode}
          initial={activeForm.detail}
          onSuccess={handleFormSuccess}
          onCancel={() => setActiveForm(null)}
        />
      ) : null}

      {/* Histórico de repasses */}
      <Card
        title={`Histórico de repasses (${total})`}
        action={
          query || period !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                router.push("/admin/repasse");
              }}
              className={btn.ghost}
            >
              Limpar filtros
            </button>
          ) : undefined
        }
      >
        {items.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-display text-base font-semibold text-cream">
              Nenhum repasse encontrado
            </p>
            <p className="mt-1 text-sm text-muted">
              {query || period !== "all"
                ? "Tente limpar os filtros ou buscar por outro termo."
                : "Clique em “+ Novo repasse” para cadastrar o primeiro veículo de repasse e emitir o contrato."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10" data-testid="repasse-list">
            {items.map((item) => {
              const isExpanded = expandedId === item.id;
              const vehicleTitle = [
                item.vehicle.brand,
                item.vehicle.model,
                item.vehicle.version,
              ]
                .filter(Boolean)
                .join(" ");
              const yearText =
                item.vehicle.year !== item.vehicle.yearModel
                  ? `${item.vehicle.year}/${item.vehicle.yearModel}`
                  : String(item.vehicle.yearModel);
              const conditionSummary =
                item.vehicle.description || item.latestContract?.vehicleCondition || "";
              const publicNotes =
                item.latestContract?.conditions ||
                extractPublicSaleNotes(item.notes ?? "");

              return (
                <article
                  key={item.id}
                  data-testid={`repasse-item-${item.id}`}
                  className="space-y-3 py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center border border-brand/60 bg-brand/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-red-200">
                          Repasse
                        </span>
                        <span className="inline-flex items-center border border-white/15 bg-asphalt/70 px-2 py-0.5 text-[11px] font-medium text-cream/85">
                          {repasseBuyerProfileLabel(item.buyerProfile)}
                        </span>
                        {item.contractCount > 1 ? (
                          <span className="inline-flex items-center border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-muted">
                            {item.contractCount} versões de contrato
                          </span>
                        ) : null}
                        <span className="text-xs text-muted">
                          {adminDate(new Date(item.saleDate))}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-semibold text-cream">
                        {vehicleTitle}{" "}
                        <span className="text-sm font-normal text-cream/75">
                          · {yearText}
                          {item.vehicle.color ? ` · ${item.vehicle.color}` : ""}
                          {item.vehicle.plate
                            ? ` · ${formatPlateDisplay(item.vehicle.plate)}`
                            : ""}
                        </span>
                      </h3>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-cream/85">
                        <span>
                          <strong>Comprador:</strong>{" "}
                          {item.customer?.name ?? "Não informado"}
                          {item.customer?.phone ? ` (${item.customer.phone})` : ""}
                        </span>
                        <span>
                          <strong>Valor:</strong> {formatAdminMoney(item.salePrice)}
                        </span>
                        <span>
                          <strong>Pagamento:</strong> {item.paymentMethod}
                        </span>
                      </div>

                      {conditionSummary ? (
                        <p className="line-clamp-2 text-xs text-cream/70">
                          <strong>Estado informado:</strong> {conditionSummary}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      {item.latestContract ? (
                        <a
                          href={`/api/admin/documentos/${item.latestContract.id}?inline=1`}
                          target="_blank"
                          rel="noreferrer"
                          className={btn.primary}
                        >
                          Contrato PDF
                        </a>
                      ) : null}
                      {item.latestReceipt ? (
                        <a
                          href={`/api/admin/documentos/${item.latestReceipt.id}?inline=1`}
                          target="_blank"
                          rel="noreferrer"
                          className={btn.outline}
                        >
                          Recibo PDF
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openItemForm(item.id, "reissue")}
                        disabled={loadingId === item.id}
                        className={btn.outline}
                      >
                        {loadingId === item.id ? "Carregando..." : "Reemitir contrato"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openItemForm(item.id, "edit")}
                        disabled={loadingId === item.id}
                        className={btn.outline}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === item.id ? null : item.id))
                        }
                        className={btn.ghost}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? "Ocultar detalhes" : "Detalhes e versões"}
                      </button>
                    </div>
                  </div>

                  {isExpanded ? (
                    <div className="space-y-4 border border-white/10 bg-asphalt/50 p-4 text-sm">
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            Placa / KM
                          </span>
                          <span className="text-cream">
                            {item.vehicle.plate
                              ? formatPlateDisplay(item.vehicle.plate)
                              : "—"}{" "}
                            · {item.vehicle.km.toLocaleString("pt-BR")} km
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            Combustível / Câmbio
                          </span>
                          <span className="text-cream">
                            {item.vehicle.fuel} · {item.vehicle.transmission}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            Chassi
                          </span>
                          <span className="font-mono text-xs text-cream">
                            {item.vehicle.chassis || "Não informado"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            RENAVAM
                          </span>
                          <span className="font-mono text-xs text-cream">
                            {item.vehicle.renavam || "Não informado"}
                          </span>
                        </div>
                      </div>

                      {conditionSummary ? (
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            Estado de conservação (cláusula do contrato)
                          </span>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-cream/90">
                            {conditionSummary}
                          </p>
                        </div>
                      ) : null}

                      {publicNotes ? (
                        <div>
                          <span className="block text-[11px] uppercase tracking-wider text-muted">
                            Observações da negociação
                          </span>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-cream/90">
                            {publicNotes}
                          </p>
                        </div>
                      ) : null}

                      <div className="space-y-2 border-t border-white/10 pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-cream">
                            Histórico de documentos ({item.documents.length})
                          </h4>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            disabled={pendingDelete}
                            className={btn.danger}
                          >
                            Excluir repasse
                          </button>
                        </div>

                        {item.documents.length === 0 ? (
                          <p className="text-xs text-muted">
                            Nenhum documento emitido ainda.
                          </p>
                        ) : (
                          <ul className="divide-y divide-white/10 border border-white/10 bg-ink/40">
                            {item.documents.map((doc) => {
                              const isLatest =
                                (doc.kind === REPASSE_CONTRACT_KIND &&
                                  item.latestContract?.id === doc.id) ||
                                (doc.kind !== REPASSE_CONTRACT_KIND &&
                                  item.latestReceipt?.id === doc.id);
                              return (
                                <li
                                  key={doc.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-cream">
                                      {commercialDocumentKindLabel(doc.kind)} nº {doc.number}
                                    </span>
                                    {isLatest ? (
                                      <span className="border border-emerald-500/40 bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-200">
                                        Atual
                                      </span>
                                    ) : (
                                      <span className="border border-white/15 px-1.5 py-0.5 text-[10px] uppercase text-muted">
                                        Histórico
                                      </span>
                                    )}
                                    <span className="text-muted">
                                      Emitido em {doc.dateLabel}
                                    </span>
                                    <span className="text-muted">
                                      · {repasseBuyerProfileLabel(doc.buyerProfile)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <a
                                      href={`/api/admin/documentos/${doc.id}?inline=1`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="underline underline-offset-4 hover:text-brand"
                                    >
                                      Visualizar
                                    </a>
                                    <a
                                      href={`/api/admin/documentos/${doc.id}`}
                                      className="underline underline-offset-4 hover:text-brand"
                                    >
                                      Baixar PDF
                                    </a>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {totalPages > 1 ? (
          <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4 text-xs text-muted">
            <span>
              Página {page} de {totalPages} ({total} repasses)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => navigateFilters({ page: page - 1 })}
                className={btn.outline}
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => navigateFilters({ page: page + 1 })}
                className={btn.outline}
              >
                Próxima
              </button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
