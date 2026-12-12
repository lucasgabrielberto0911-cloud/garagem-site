"use client";
import { normalizeAdminPhone } from "@/lib/admin-phone";
import { formatAdminMoney as formatCurrencyBRL } from "@/lib/admin-money";
import {
  buildSalesFilterParams,
  normalizeSalesQuery,
  SALES_PAYMENT_FILTER_OPTIONS,
} from "@/lib/admin-sales-search";

import { moneyInput, moneyTyping, parseMoneyBR } from "@/lib/admin-money";
import { adminDate, localDateInput } from "@/lib/admin-date";
import { exportAdminCsv } from "@/lib/admin-export-client";
import Link from "next/link";
import { useUnsavedChangesWarning } from "@/components/admin/useUnsavedChangesWarning";
import { adminMutation } from "@/lib/admin-mutation";
import { focusAdminError } from "@/lib/admin-form-focus";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { confirmDiscard, useConfirmDialog } from "@/components/admin/useConfirmDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { InfiniteSentinel } from "@/components/InfiniteSentinel";
import { IconCash } from "@/components/admin/icons";
import {
  Card,
  EmptyState,
  Field,
  btn,
  inputClass,
} from "@/components/admin/ui";
import { SearchSelect } from "@/components/admin/SearchSelect";
import { SaleContractReissue } from "@/components/admin/SaleContractReissue";
import {
  buildEarlyReleasePayload,
  createInitialEarlyReleaseDraft,
  SaleEarlyReleaseSection,
  type EarlyReleaseDraft,
} from "@/components/admin/SaleEarlyReleaseSection";
import {
  SalePaymentEditor,
  type LockedPromissoryInfo,
  type LockedSignalInfo,
} from "@/components/admin/SalePaymentEditor";
import { SalesToolbar } from "@/components/admin/sales/SalesToolbar";
import { SalesPaymentTags } from "@/components/admin/sales/SalesPaymentTags";
import { SalesRowActions } from "@/components/admin/sales/SalesRowActions";
import {
  createSale,
  deleteSale,
  getAdminSaleById,
  getSaleContractContext,
  updateSale,
  type SaleContractContext,
} from "@/app/admin/vendas/actions";
import {
  parseAndValidateEarlyRelease,
  parseVehicleCustomerIds,
  sumContractPayments,
  summarizeContractPayments,
  type ContractPaymentItem,
  type ContractPaymentMethod,
} from "@/lib/admin-commercial";
import {
  applyMoneyDraftsToPayments,
  parseMoneyDraftBR,
  paymentProblem,
  resolveLockedSaleSignal,
} from "@/lib/sale-flow-validation";
import {
  cleanSaleNotes,
  extractPublicSaleNotes,
  extractSaleRealCommission,
  extractSaleSellerOrNull,
  hasSaleCommission,
  mergeContractConditions,
} from "@/lib/sales-goals";
import { parseSalePaymentChips } from "@/lib/sales-payment-chips";
import {
  formatCpfBR,
  formatPhoneBR,
  formatPlateDisplay,
  formatPlateInput,
  isValidCpf,
  isValidPlate,
  normalizePlate,
} from "@/lib/format";
import {
  CONSIGNED_LABEL,
  expectedMargin,
  hasCostBasis,
  investedTotal,
} from "@/lib/vehicle-ops";

export const PAYMENT_METHODS = [
  "À vista (Pix/dinheiro)",
  "Financiamento",
  "Consórcio",
  "Carta de crédito",
  "Cartão",
  "Troca + valor",
  "Histórico",
  "Outro",
] as const;

export type SaleRow = {
  id: string;
  updatedAt: Date;
  salePrice: number;
  paymentMethod: string;
  saleDate: Date;
  notes: string | null;
  /** false = venda do estoque sem contrato emitido (modal ou venda rápida). */
  hasContract?: boolean;
  vehicle: {
    id: string;
    brand: string;
    model: string;
    yearModel: number;
    plate: string | null;
    chassis: string | null;
    renavam: string | null;
    historical: boolean;
    purchasePrice: number | null;
    consigned: boolean;
    costs: Array<{ amount: number }>;
  };
  customer: { id: string; name: string; phone: string; cpf?: string | null; rg?: string | null; address?: string | null } | null;
};

export type SellableVehicle = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  yearModel: number;
  plate?: string | null;
  chassis?: string | null;
  renavam?: string | null;
  price: number;
  status: string;
  purchasePrice: number | null;
  consigned: boolean;
  costs: Array<{ amount: number }>;
};

export type CustomerOption = { id: string; name: string; phone: string; cpf?: string | null; rg?: string | null; address?: string | null };

type SaleSource = "estoque" | "historica";

function formatDate(date: Date) {
  return adminDate(new Date(date));
}

function saleFinance(
  salePrice: number,
  vehicle: Pick<SaleRow["vehicle"], "purchasePrice" | "costs" | "consigned">,
) {
  const { purchasePrice, costs } = vehicle;
  const options = { consigned: vehicle.consigned };
  if (!hasCostBasis(purchasePrice, costs, options)) return null;
  const margin = expectedMargin(salePrice, purchasePrice, costs, options);
  return {
    invested: investedTotal(purchasePrice, costs, options),
    margin,
  };
}

const PERIODS = [
  { value: "all", label: "Todo o período" },
  { value: "month", label: "Mês atual" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
  { value: "year", label: "Ano atual" },
] as const;

type Period = (typeof PERIODS)[number]["value"];

const NEW_CUSTOMER_OPTION = {
  id: "novo",
  label: "Sem cliente / novo",
};

function vehicleOptionLabel(vehicle: SellableVehicle) {
  return `${vehicle.brand} ${vehicle.model}${
    vehicle.version ? ` ${vehicle.version}` : ""
  } · ${vehicle.yearModel} · ${formatCurrencyBRL(vehicle.price)}`;
}

function customerOptionLabel(customer: CustomerOption) {
  return `${customer.name}${customer.phone ? ` · ${formatPhoneBR(customer.phone)}` : ""}${customer.cpf ? ` · CPF ${customer.cpf}` : ""}`;
}

function todayInputValue() {
  return dateInputFrom(new Date());
}

function dateInputFrom(date: Date) {
  return localDateInput(date);
}

function missingContract(sale: SaleRow) {
  return !sale.vehicle.historical && sale.hasContract === false;
}

function customerPhoneDigits(customer: SaleRow["customer"]) {
  return customer?.phone?.replace(/\D/g, "") ?? "";
}

function hydrateSale(sale: SaleRow): SaleRow {
  return {
    ...sale,
    saleDate: new Date(sale.saleDate),
  };
}

type FilterFocusControlId =
  | "sales-filter-period"
  | "sales-filter-payment"
  | "sales-filter-seller"
  | "sales-search";

const PENDING_FILTER_FOCUS_KEY = "garagem:admin-vendas:pending-filter-focus";
const PENDING_FILTER_FOCUS_TTL_MS = 10_000;
const FILTER_FOCUS_CONTROL_IDS = new Set<string>([
  "sales-filter-period",
  "sales-filter-payment",
  "sales-filter-seller",
  "sales-search",
]);

type PendingFilterFocus = {
  id: FilterFocusControlId;
  at: number;
};

let pendingFilterFocusFallback: PendingFilterFocus | null = null;

function isFilterFocusControlId(value: unknown): value is FilterFocusControlId {
  return typeof value === "string" && FILTER_FOCUS_CONTROL_IDS.has(value);
}

function savePendingFilterFocus(id: FilterFocusControlId) {
  if (typeof window === "undefined") return;
  const payload: PendingFilterFocus = { id, at: Date.now() };
  pendingFilterFocusFallback = payload;
  try {
    window.sessionStorage.setItem(
      PENDING_FILTER_FOCUS_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // sessionStorage indisponível; o fallback em memória cobre a mesma aba.
  }
}

function clearPendingFilterFocus() {
  pendingFilterFocusFallback = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_FILTER_FOCUS_KEY);
  } catch {
    // ignora indisponibilidade de sessionStorage
  }
}

function consumePendingFilterFocus(): FilterFocusControlId | null {
  let payload = pendingFilterFocusFallback;
  if (!payload && typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(PENDING_FILTER_FOCUS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: unknown; at?: unknown };
        if (
          isFilterFocusControlId(parsed.id) &&
          typeof parsed.at === "number"
        ) {
          payload = { id: parsed.id, at: parsed.at };
        }
      }
    } catch {
      payload = null;
    }
  }
  clearPendingFilterFocus();
  if (!payload) return null;
  if (Date.now() - payload.at > PENDING_FILTER_FOCUS_TTL_MS) return null;
  return payload.id;
}

function canRestoreFilterFocus(target: HTMLElement): boolean {
  if (!target.isConnected || target.offsetParent === null) return false;
  if (
    (target instanceof HTMLSelectElement || target instanceof HTMLInputElement) &&
    target.disabled
  ) {
    return false;
  }
  // Evita abrir o teclado virtual no celular ao restaurar foco em campo de texto.
  if (target instanceof HTMLInputElement && typeof window !== "undefined") {
    const isDesktopViewport = window.matchMedia("(min-width: 768px)").matches;
    const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
    if (!isDesktopViewport || isCoarsePointer) return false;
  }
  return true;
}

function restorePendingFilterFocus() {
  if (typeof document === "undefined") return;
  const controlId = consumePendingFilterFocus();
  if (!controlId) return;
  const active = document.activeElement;
  if (
    active &&
    active !== document.body &&
    active !== document.documentElement
  ) {
    return;
  }
  const target = document.getElementById(controlId);
  if (target && canRestoreFilterFocus(target)) {
    target.focus({ preventScroll: true });
    return;
  }
  if (controlId !== "sales-search") {
    const fallback = document.getElementById("sales-search");
    if (fallback && canRestoreFilterFocus(fallback)) {
      fallback.focus({ preventScroll: true });
    }
  }
}

export function SalesManager({
  sales,
  salesTotal,
  pageSize,
  period,
  periodRevenue,
  reviewCount = 0,
  query = "",
  paymentFilter = "",
  sellerFilter = "",
  onlyLowPrice = false,
  sellerOptions = [],
  hasUnassignedSellers = false,
  initialSaleId,
  initialOpenContract = false,
}: {
  sales: SaleRow[];
  salesTotal: number;
  pageSize: number;
  period: Period;
  periodRevenue: number;
  reviewCount?: number;
  query?: string;
  paymentFilter?: string;
  sellerFilter?: string;
  onlyLowPrice?: boolean;
  sellerOptions?: string[];
  hasUnassignedSellers?: boolean;
  initialSaleId?: string;
  initialOpenContract?: boolean;
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const router = useRouter();
  const [exporting, setExporting] = useState(false);
  const [term, setTerm] = useState(query);
  const [expandedSaleIds, setExpandedSaleIds] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [rows, setRows] = useState(() => sales.map(hydrateSale));
  const [total, setTotal] = useState(salesTotal);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const loadingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [source, setSource] = useState<SaleSource>("estoque");
  const [isPending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [vehicleId, setVehicleId] = useState("");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [yearModel, setYearModel] = useState("");
  const [customerId, setCustomerId] = useState("novo");
  const [customerName, setCustomerName] = useState("");
  const [price, setPrice] = useState("");
  const [phone, setPhone] = useState("");
  const [plate, setPlate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [sellerName, setSellerName] = useState("");
  const [commission, setCommission] = useState("");
  const [saleDate, setSaleDate] = useState(todayInputValue());
  const [notes, setNotes] = useState("");
  const [editChassis, setEditChassis] = useState("");
  const [editRenavam, setEditRenavam] = useState("");
  const [editCustomerCpf, setEditCustomerCpf] = useState("");
  const [editCustomerRg, setEditCustomerRg] = useState("");
  const [editCustomerAddress, setEditCustomerAddress] = useState("");
  const [editCtx, setEditCtx] = useState<SaleContractContext | null>(null);
  const [editCtxLoading, setEditCtxLoading] = useState(false);
  const [editPayments, setEditPayments] = useState<ContractPaymentItem[]>([]);
  const [editSignal, setEditSignal] = useState(false);
  const [editMoneyDrafts, setEditMoneyDrafts] = useState<Record<string, string>>({});
  const [editStructuredActive, setEditStructuredActive] = useState(false);
  const [editEarlyReleaseDraft, setEditEarlyReleaseDraft] = useState<EarlyReleaseDraft>(
    () => createInitialEarlyReleaseDraft(null, todayInputValue()),
  );
  const [cancelTarget, setCancelTarget] = useState<SaleRow | null>(null);
  const [pickedVehicle, setPickedVehicle] = useState<SellableVehicle | null>(null);
  const [pickedCustomer, setPickedCustomer] = useState<CustomerOption | null>(
    null,
  );
  const [contractAutoOpenSaleId, setContractAutoOpenSaleId] = useState<
    string | null
  >(null);
  const [contractPanelOpen, setContractPanelOpen] = useState(false);
  const [deepLinkNotice, setDeepLinkNotice] = useState("");
  const autoOpenedSaleRef = useRef<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;

  const isEditing = editingId !== null;
  const isHistorical = source === "historica";
  const isEditingStock = isEditing && !isHistorical;
  const isNewCustomer = customerId === "" || customerId === "novo";
  const editingSale = isEditing
    ? (rows.find((sale) => sale.id === editingId) ?? null)
    : null;

  const editSignalLock = (() => {
    if (!isEditingStock || !editCtx) return { status: "none" as const };
    const originalCustomerId = editCtx.sale.customerId ?? "";
    if (customerId === originalCustomerId) {
      return editCtx.signalLock;
    }
    const reservationMatchesCustomer = Boolean(
      editCtx.reservation &&
        editCtx.reservation.deposit > 0 &&
        (!customerId ||
          customerId === "novo" ||
          editCtx.reservation.customerId === customerId),
    );
    return resolveLockedSaleSignal({
      reservationDeposit: reservationMatchesCustomer
        ? editCtx.reservation!.deposit
        : 0,
      receipt: editCtx.existingSignalReceipt
        ? {
            amount: editCtx.existingSignalReceipt.amount,
            number: editCtx.existingSignalReceipt.number,
            date: editCtx.existingSignalReceipt.date,
          }
        : null,
    });
  })();

  const editLockedSignal: LockedSignalInfo | null = (() => {
    if (editSignalLock.status === "conflict") {
      return { status: "conflict", reason: editSignalLock.message };
    }
    if (editSignalLock.status === "locked") {
      return {
        status: "locked",
        amount: editSignalLock.amount,
        reason: editSignalLock.receiptNumber
          ? `Sinal vinculado ao recibo nº ${editSignalLock.receiptNumber}. Para não divergir do documento já emitido, não pode ser apagado nem alterado aqui.`
          : "Sinal vinculado à reserva do veículo. Não pode ser apagado nem alterado na edição da venda.",
      };
    }
    return null;
  })();

  const editLockedPromissory: LockedPromissoryInfo | null = (() => {
    if (!isEditingStock) return null;
    if (editCtx?.preservedPromissory?.status === "preserved") {
      return {
        status: "preserved",
        payment: editCtx.preservedPromissory.payment,
        reason:
          "Promissórias já vinculadas a esta venda. Para evitar duplicação ou perda de vínculo, este item permanece bloqueado na edição; gerencie notas na aba Promissórias.",
      };
    }
    if (editCtx?.preservedPromissory?.status === "blocked") {
      return {
        status: "blocked",
        amount: editCtx.preservedPromissory.amount,
        reason: editCtx.preservedPromissory.reason,
      };
    }
    return {
      status: "unavailable",
      reason:
        "Promissórias não são emitidas na edição da venda (use a aba Promissórias ou o fluxo Iniciar venda).",
    };
  })();

  const editTotalNumber = parseMoneyDraftBR(price) ?? 0;
  const editBaseSelectedPayments: ContractPaymentItem[] = (() => {
    let list = editPayments.filter(
      (p) => p.method !== "sinal" && p.method !== "promissoria",
    );
    if (editLockedSignal?.status === "locked") {
      list = [
        ...list,
        {
          method: "sinal",
          amount: editLockedSignal.amount,
          signalDate:
            editCtx?.existingSignalReceipt?.date ??
            editCtx?.previousContract?.signal?.date,
        },
      ];
    } else if (editSignal && editLockedSignal?.status !== "conflict") {
      const existingSignal = editPayments.find((p) => p.method === "sinal");
      list = [...list, { method: "sinal", amount: existingSignal?.amount ?? 0 }];
    }
    if (editLockedPromissory?.status === "preserved") {
      list = [...list, editLockedPromissory.payment];
    }
    return list;
  })();
  const editSelectedPayments = applyMoneyDraftsToPayments(
    editBaseSelectedPayments,
    editMoneyDrafts,
  );
  const editPaymentTotal = sumContractPayments(editSelectedPayments);
  const editVehicleMissingPlate = Boolean(
    isEditingStock &&
      (pickedVehicle ? !pickedVehicle.plate?.trim() : editCtx ? !editCtx.vehicle.plate?.trim() : false),
  );

  function editMoneyField(
    key: string,
    value: number | undefined,
    update: (amount: number) => void,
  ) {
    const dropDraft = () =>
      setEditMoneyDrafts((drafts) => {
        const next = { ...drafts };
        delete next[key];
        return next;
      });
    return {
      value: editMoneyDrafts[key] ?? moneyInput(value),
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        const nextVal = event.target.value;
        setEditStructuredActive(true);
        setDirty(true);
        setEditMoneyDrafts((drafts) => ({ ...drafts, [key]: nextVal }));
        update(parseMoneyDraftBR(nextVal) ?? 0);
      },
      onBlur: () => {
        const parsed = parseMoneyDraftBR(editMoneyDrafts[key] ?? moneyInput(value));
        if (parsed !== null) update(parsed);
        dropDraft();
      },
    };
  }

  function toggleEditPayment(method: ContractPaymentMethod) {
    if (method === "promissoria") return;
    if (method === "sinal" && editLockedSignal) return;
    setEditStructuredActive(true);
    setDirty(true);
    if (method === "sinal") {
      const next = !editSignal;
      setEditSignal(next);
      if (!next) {
        setEditMoneyDrafts((drafts) => {
          const copy = { ...drafts };
          delete copy.signal;
          return copy;
        });
      }
      setEditPayments((rows) =>
        next
          ? [...rows.filter((p) => p.method !== "sinal"), { method: "sinal", amount: 0 }]
          : rows.filter((p) => p.method !== "sinal"),
      );
      return;
    }
    const removing = editPayments.some((p) => p.method === method);
    if (removing) {
      setEditMoneyDrafts((drafts) => {
        const copy = { ...drafts };
        if (method === "financiamento") {
          delete copy.financiado;
          delete copy.entrada;
          delete copy.parcela;
        } else if (method === "carta_credito") {
          delete copy.carta_credito;
          delete copy.carta_credito_total;
        } else {
          delete copy[method];
        }
        return copy;
      });
    }
    setEditPayments((rows) =>
      removing
        ? rows.filter((p) => p.method !== method)
        : [...rows, { method, amount: 0 }],
    );
  }

  function updateEditPayment(
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) {
    setEditStructuredActive(true);
    setDirty(true);
    setEditPayments((rows) => {
      if (method === "sinal" && !rows.some((p) => p.method === "sinal")) {
        return [...rows, { method: "sinal", amount: 0, ...patch }];
      }
      return rows.map((p) => (p.method === method ? { ...p, ...patch } : p));
    });
  }

  function useRemainingForEditPayment(
    method: ContractPaymentMethod,
    amount: number,
  ) {
    const committed = applyMoneyDraftsToPayments(editPayments, editMoneyDrafts);
    setEditMoneyDrafts({});
    setEditStructuredActive(true);
    setDirty(true);
    setEditPayments(
      committed.map((p) => (p.method === method ? { ...p, amount } : p)),
    );
  }

  useUnsavedChangesWarning(dirty && open);

  const selectedVehicle = pickedVehicle;
  const hasActiveFilters = Boolean(
    period !== "all" || query || paymentFilter || sellerFilter || onlyLowPrice,
  );

  function toggleExpandedSale(saleId: string) {
    setExpandedSaleIds((current) =>
      current.includes(saleId)
        ? current.filter((id) => id !== saleId)
        : [...current, saleId],
    );
  }

  function navigateWithFilters(
    overrides: {
      period?: Period;
      q?: string;
      payment?: string;
      seller?: string;
      lowPrice?: boolean;
    },
    focusControlId?: FilterFocusControlId,
  ) {
    const currentQs = buildSalesFilterParams({
      period,
      q: query,
      payment: paymentFilter,
      seller: sellerFilter,
      lowPrice: onlyLowPrice,
    }).toString();
    const params = buildSalesFilterParams({
      period: overrides.period ?? period,
      q: overrides.q !== undefined ? overrides.q : query,
      payment: overrides.payment !== undefined ? overrides.payment : paymentFilter,
      seller: overrides.seller !== undefined ? overrides.seller : sellerFilter,
      lowPrice: overrides.lowPrice !== undefined ? overrides.lowPrice : onlyLowPrice,
    });
    const qs = params.toString();
    if (focusControlId && qs !== currentQs) {
      savePendingFilterFocus(focusControlId);
    }
    router.push(qs ? `/admin/vendas?${qs}` : "/admin/vendas", { scroll: false });
  }

  function handlePeriodChange(next: Period) {
    navigateWithFilters({ period: next }, "sales-filter-period");
  }

  function handlePaymentFilterChange(next: string) {
    navigateWithFilters({ payment: next }, "sales-filter-payment");
  }

  function handleSellerFilterChange(next: string) {
    navigateWithFilters({ seller: next }, "sales-filter-seller");
  }

  function handleToggleLowPrice() {
    const focusControl =
      typeof document !== "undefined" &&
      document.activeElement?.id === "sales-search"
        ? "sales-search"
        : undefined;
    navigateWithFilters({ lowPrice: !onlyLowPrice }, focusControl);
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWithFilters({ q: normalizeSalesQuery(term) }, "sales-search");
  }

  function handleClearQuery() {
    setTerm("");
    navigateWithFilters({ q: "" }, "sales-search");
  }

  function handleClearAllFilters() {
    setTerm("");
    if (hasActiveFilters) {
      savePendingFilterFocus("sales-search");
      router.push("/admin/vendas", { scroll: false });
    }
    if (typeof document !== "undefined") {
      document.getElementById("sales-search")?.focus({ preventScroll: true });
    }
  }

  async function handleExportCsv() {
    setExporting(true);
    try {
      const params = buildSalesFilterParams({
        period,
        q: query,
        payment: paymentFilter,
        seller: sellerFilter,
        lowPrice: onlyLowPrice,
      });
      params.set("type", "sales");
      await exportAdminCsv(
        `/api/admin/export?${params.toString()}`,
        `vendas-garagem-${localDateInput()}.csv`,
      );
      toast.success("CSV exportado.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Falha na exportação.",
      );
    } finally {
      setExporting(false);
    }
  }

  const hasMore = rows.length < total;

  async function loadMoreSales() {
    if (loadingRef.current || !hasMore) return;
    const seq = ++loadSeqRef.current;
    loadingRef.current = true;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const nextPage = page + 1;
      const params = buildSalesFilterParams({
        period,
        q: query,
        payment: paymentFilter,
        seller: sellerFilter,
        lowPrice: onlyLowPrice,
      });
      params.set("page", String(nextPage));
      params.set("pageSize", String(pageSize));
      const response = await fetch(`/api/admin/vendas?${params.toString()}`);
      if (!response.ok) throw new Error("fetch");
      const data = (await response.json()) as {
        sales?: SaleRow[];
        total?: number;
      };
      if (seq !== loadSeqRef.current) return;
      const incoming = (data.sales ?? []).map(hydrateSale);
      setTotal(data.total ?? total);
      setRows((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...incoming.filter((item) => !seen.has(item.id))];
      });
      setPage(nextPage);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setLoadError(true);
      toast.error("Não foi possível carregar mais vendas.");
    } finally {
      if (seq === loadSeqRef.current) {
        loadingRef.current = false;
        setLoadingMore(false);
      }
    }
  }

  useEffect(() => {
    setTerm(query);
  }, [query]);

  useEffect(() => {
    loadSeqRef.current += 1;
    loadingRef.current = false;
    setLoadingMore(false);
    setLoadError(false);
    setExpandedSaleIds([]);
    const frame = requestAnimationFrame(() => {
      restorePendingFilterFocus();
    });
    return () => cancelAnimationFrame(frame);
  }, [period, query, paymentFilter, sellerFilter, onlyLowPrice]);

  useEffect(() => {
    const incoming = sales.map(hydrateSale);
    setRows((current) => {
      const currentEditingId = editingIdRef.current;
      if (
        currentEditingId &&
        !incoming.some((item) => item.id === currentEditingId)
      ) {
        const preserved = current.find((item) => item.id === currentEditingId);
        if (preserved) return [preserved, ...incoming];
      }
      return incoming;
    });
    setTotal(salesTotal);
    setPage(1);
  }, [sales, salesTotal]);

  useEffect(() => {
    if (!initialSaleId || autoOpenedSaleRef.current === initialSaleId) return;
    let active = true;
    const shouldOpenContract =
      initialOpenContract ||
      (typeof window !== "undefined" && window.location.hash === "#contrato");

    async function openInitialSale() {
      let match = sales.find((sale) => sale.id === initialSaleId) ?? null;
      if (!match) {
        try {
          match = await getAdminSaleById(initialSaleId!);
        } catch {
          if (active) {
            setDeepLinkNotice(
              "Não foi possível carregar a venda selecionada.",
            );
          }
          return;
        }
        if (!active) return;
        if (!match) {
          setDeepLinkNotice("Venda não encontrada.");
          return;
        }
        const fetched = hydrateSale(match);
        setRows((current) =>
          current.some((item) => item.id === fetched.id)
            ? current
            : [fetched, ...current],
        );
      }
      if (!active || !match) return;
      autoOpenedSaleRef.current = initialSaleId!;
      setDeepLinkNotice("");
      setContractAutoOpenSaleId(shouldOpenContract ? match.id : null);
      await startEdit(hydrateSale(match), {
        preserveContractAutoOpen: shouldOpenContract,
      });
    }

    void openInitialSale();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSaleId, initialOpenContract, sales]);

  const periodTotal = periodRevenue;

  const liveSalePrice = parseMoneyBR(price) || 0;
  const liveFinance = !isHistorical
    ? selectedVehicle
      ? saleFinance(liveSalePrice || selectedVehicle.price, selectedVehicle)
      : null
    : editingSale
      ? saleFinance(liveSalePrice || editingSale.salePrice, editingSale.vehicle)
      : null;

  async function loadVehicleOptions(query: string, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    params.set("take", "20");
    const response = await fetch(`/api/admin/vendas/veiculos?${params}`, {
      signal,
    });
    if (!response.ok) throw new Error("fetch");
    const data = (await response.json()) as { vehicles?: SellableVehicle[] };
    return (data.vehicles ?? []).map((vehicle) => ({
      ...vehicle,
      label: vehicleOptionLabel(vehicle),
    }));
  }

  async function loadCustomerOptions(query: string, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    params.set("take", "20");
    const response = await fetch(`/api/admin/clientes?${params}`, { signal });
    if (!response.ok) throw new Error("fetch");
    const data = (await response.json()) as { customers?: CustomerOption[] };
    return (data.customers ?? []).map((customer) => ({
      ...customer,
      label: customerOptionLabel(customer),
    }));
  }

  function resetForm() {
    editingIdRef.current = null;
    setEditingId(null);
    setContractAutoOpenSaleId(null);
    setContractPanelOpen(false);
    setSource("estoque");
    setVehicleId("");
    setPickedVehicle(null);
    setBrand("");
    setModel("");
    setYearModel("");
    setCustomerId("novo");
    setPickedCustomer(null);
    setCustomerName("");
    setPrice("");
    setPhone("");
    setPlate("");
    setPaymentMethod("");
    setSellerName("");
    setCommission("");
    setSaleDate(todayInputValue());
    setNotes("");
    setEditChassis("");
    setEditRenavam("");
    setEditCustomerCpf("");
    setEditCustomerRg("");
    setEditCustomerAddress("");
    setEditCtx(null);
    setEditCtxLoading(false);
    setEditPayments([]);
    setEditSignal(false);
    setEditMoneyDrafts({});
    setEditStructuredActive(false);
    setEditEarlyReleaseDraft(createInitialEarlyReleaseDraft(null, todayInputValue()));
    setErrors({});
  }

  function openSaleContract(sale: SaleRow) {
    router.push(`/admin/veiculos/${sale.vehicle.id}?view=operacao`);
  }

  async function startEdit(
    sale: SaleRow,
    options?: { preserveContractAutoOpen?: boolean },
  ) {
    if (
      dirty &&
      open &&
      !(await confirmDiscard(confirmAction, "desta venda"))
    )
      return;
    setDirty(false);
    setOpen(true);
    editingIdRef.current = sale.id;
    setEditingId(sale.id);
    setContractPanelOpen(Boolean(options?.preserveContractAutoOpen));
    if (!options?.preserveContractAutoOpen) {
      setContractAutoOpenSaleId(null);
    }
    setSource(sale.vehicle.historical ? "historica" : "estoque");
    setVehicleId(sale.vehicle.id);
    setPickedVehicle(
      sale.vehicle.historical
        ? null
        : {
            id: sale.vehicle.id,
            brand: sale.vehicle.brand,
            model: sale.vehicle.model,
            version: null,
            yearModel: sale.vehicle.yearModel,
            plate: sale.vehicle.plate,
            chassis: sale.vehicle.chassis,
            renavam: sale.vehicle.renavam,
            price: sale.salePrice,
            status: "vendido",
            purchasePrice: sale.vehicle.purchasePrice,
            consigned: sale.vehicle.consigned,
            costs: sale.vehicle.costs ?? [],
          },
    );
    setBrand(sale.vehicle.brand);
    setModel(sale.vehicle.model);
    setYearModel(
      sale.vehicle.yearModel > 0 ? String(sale.vehicle.yearModel) : "",
    );
    setPlate(sale.vehicle.plate ? formatPlateDisplay(sale.vehicle.plate) : "");
    setEditChassis(sale.vehicle.chassis ?? "");
    setEditRenavam(sale.vehicle.renavam ?? "");
    setPrice(moneyInput(sale.salePrice));
    setCustomerId(sale.customer?.id ?? "novo");
    setPickedCustomer(sale.customer);
    setCustomerName(
      sale.customer && sale.customer.name !== "Não informado"
        ? sale.customer.name
        : "",
    );
    setPhone(sale.customer?.phone ? formatPhoneBR(sale.customer.phone) : "");
    setEditCustomerCpf(sale.customer?.cpf ? formatCpfBR(sale.customer.cpf) : "");
    setEditCustomerRg(sale.customer?.rg ?? "");
    setEditCustomerAddress(sale.customer?.address ?? "");
    setPaymentMethod(sale.paymentMethod);
    const seller = extractSaleSellerOrNull(sale);
    setSellerName(seller ?? "");
    const comm = hasSaleCommission(sale) ? extractSaleRealCommission(sale) : null;
    setCommission(comm != null ? moneyInput(comm) : "");
    setSaleDate(dateInputFrom(new Date(sale.saleDate)));
    const initialPublicNotes = extractPublicSaleNotes(sale.notes);
    setNotes(initialPublicNotes);
    setEditCtx(null);
    setEditPayments([]);
    setEditSignal(false);
    setEditMoneyDrafts({});
    setEditStructuredActive(false);
    setEditEarlyReleaseDraft(
      createInitialEarlyReleaseDraft(null, dateInputFrom(new Date(sale.saleDate))),
    );
    setErrors({});

    if (!sale.vehicle.historical) {
      setEditCtxLoading(true);
      const targetSaleId = sale.id;
      getSaleContractContext(targetSaleId)
        .then((ctx) => {
          if (editingIdRef.current !== targetSaleId || !ctx) return;
          setEditCtx(ctx);
          setEditChassis(ctx.vehicle.chassis ?? "");
          setEditRenavam(ctx.vehicle.renavam ?? "");
          const mergedNotes = mergeContractConditions(
            ctx.sale.publicNotes,
            ctx.previousContract?.conditions,
          );
          setNotes((current) =>
            current === initialPublicNotes ? mergedNotes : current,
          );
          if (ctx.sale.customer) {
            setEditCustomerCpf(ctx.sale.customer.cpf ? formatCpfBR(ctx.sale.customer.cpf) : "");
            setEditCustomerRg(ctx.sale.customer.rg ?? "");
            setEditCustomerAddress(ctx.sale.customer.address ?? "");
          }
          const prevPayments = ctx.previousContract?.payments ?? [];
          setEditEarlyReleaseDraft(
            createInitialEarlyReleaseDraft(
              ctx.previousContract?.earlyRelease ?? null,
              dateInputFrom(new Date(ctx.sale.saleDate)),
            ),
          );
          const hasPreservedPromissory =
            ctx.preservedPromissory?.status === "preserved";
          const hasLockedSignal = ctx.signalLock.status === "locked";
          if (prevPayments.length > 0 || hasPreservedPromissory) {
            const withoutPromissory = prevPayments.filter(
              (p) => p.method !== "promissoria",
            );
            setEditPayments(withoutPromissory);
            setEditSignal(
              hasLockedSignal ||
                withoutPromissory.some((p) => p.method === "sinal" && p.amount > 0),
            );
            setEditStructuredActive(true);
          } else {
            setEditPayments([]);
            setEditSignal(hasLockedSignal);
            setEditStructuredActive(false);
          }
        })
        .catch(() => {
          // Mantém fallback legado se falhar ao carregar contexto
        })
        .finally(() => {
          if (editingIdRef.current === targetSaleId) {
            setEditCtxLoading(false);
          }
        });
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (isPending) return;
    const amount = parseMoneyBR(price);
    // Mostra todos os campos com problema de uma vez, em vez de um erro por tentativa.
    const problems: Record<string, string> = {};
    if (isHistorical) {
      if (!brand.trim()) problems.brand = "Informe a marca.";
      if (!model.trim()) problems.model = "Informe o modelo.";
      if (!plate.trim() || !isValidPlate(plate.trim())) problems.plate = "Informe a placa completa (ABC1D23 ou ABC-1234).";
    } else if (!vehicleId) {
      problems.vehicleId = "Escolha o veículo vendido.";
    }
    if (amount == null || amount <= 0) problems.salePrice = "Informe o valor em reais, por exemplo 35.000,50.";
    if (saleDate && saleDate > todayInputValue()) {
      problems.saleDate = "A data da venda não pode ser futura.";
    }

    if (isEditingStock) {
      if (editVehicleMissingPlate) {
        const trimmedPlate = plate.trim();
        if (!trimmedPlate) {
          problems.plate = "Informe a placa do veículo vendido (ABC1D23 ou ABC-1234).";
        } else if (!isValidPlate(trimmedPlate)) {
          problems.plate =
            "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).";
        }
      }
      const idCheck = parseVehicleCustomerIds({
        chassis: editChassis,
        renavam: editRenavam,
        rg: editCustomerRg,
      });
      if (idCheck.error) {
        if (idCheck.error.startsWith("Chassi")) problems.chassis = idCheck.error;
        else if (idCheck.error.startsWith("RENAVAM")) problems.renavam = idCheck.error;
        else problems.customerRg = idCheck.error;
      }
      const cpfDigits = editCustomerCpf.replace(/\D/g, "");
      if (cpfDigits && !isValidCpf(cpfDigits)) {
        problems.customerCpf = "CPF inválido. Confira os 11 dígitos.";
      }
      if (editLockedPromissory?.status === "blocked") {
        problems.paymentMethod = editLockedPromissory.reason;
      } else if (editStructuredActive && editLockedSignal?.status === "conflict") {
        problems.paymentMethod = editLockedSignal.reason;
      } else if (editStructuredActive) {
        if (
          isNewCustomer &&
          !customerName.trim() &&
          !phone.trim() &&
          (editCtx?.hasSaleContract || Boolean(editCtx?.sale.customerId))
        ) {
          problems.customerId =
            "Esta venda já possui comprador ou contrato emitido. Informe o comprador para salvar a edição e gerar a nova versão do contrato.";
        }
        const payErr = paymentProblem(amount ?? 0, editSelectedPayments);
        if (payErr) problems.paymentMethod = payErr;
        else if (editEarlyReleaseDraft.enabled) {
          const earlyPayload = buildEarlyReleasePayload(
            editEarlyReleaseDraft,
            amount ?? 0,
            editSelectedPayments,
          );
          const earlyCheck = parseAndValidateEarlyRelease(
            earlyPayload,
            amount ?? 0,
            editSelectedPayments,
          );
          if (!earlyCheck.ok) problems.earlyRelease = earlyCheck.message;
        }
      } else if (editEarlyReleaseDraft.enabled) {
        problems.earlyRelease =
          "Selecione as formas de pagamento acima para ativar a liberação antecipada do veículo.";
      } else if (!paymentMethod) {
        problems.paymentMethod = "Escolha pelo menos uma forma de pagamento.";
      }
    } else if (!isHistorical && !paymentMethod) {
      problems.paymentMethod = "Escolha a forma de pagamento.";
    }

    if (isNewCustomer && (customerName.trim() || phone.trim())) {
      if (!customerName.trim()) problems.customerName = "Informe o nome do cliente, ou apague o telefone para registrar sem cliente.";
      if (!normalizeAdminPhone(phone)) problems.customerPhone = "Telefone incompleto: informe com DDD (10 ou 11 dígitos).";
    } else if (isEditingStock && !isNewCustomer && pickedCustomer) {
      if (!customerName.trim()) problems.customerName = "Informe o nome do comprador.";
      if (!normalizeAdminPhone(phone)) problems.customerPhone = "Telefone incompleto: informe com DDD (10 ou 11 dígitos).";
    }

    const problemNames = Object.keys(problems);
    if (problemNames.length > 0 || amount == null) {
      setErrors(problems);
      focusAdminError(form, problemNames[0]);
      toast.error(
        problems.paymentMethod ??
          problems.earlyRelease ??
          (problemNames.length === 1
            ? "Corrija o campo destacado."
            : `Corrija os ${problemNames.length} campos destacados.`),
      );
      return;
    }
    setErrors({});
    const effectivePaymentSummary =
      isEditingStock && editStructuredActive
        ? summarizeContractPayments(editSelectedPayments)
        : paymentMethod || "Histórico";
    const vehicleLabel = isHistorical ? `${brand} ${model}` : selectedVehicle ? `${selectedVehicle.brand} ${selectedVehicle.model}` : "Veículo selecionado";
    const buyerLabel = isNewCustomer ? customerName.trim() || "sem cliente" : customerName.trim() || pickedCustomer?.name || "cliente selecionado";
    const confirmed = await confirmAction({
      title: `${isEditing ? "Salvar" : "Registrar"} venda?`,
      description: [
        `${vehicleLabel} por ${formatCurrencyBRL(amount)}`,
        `Cliente: ${buyerLabel}`,
        `Pagamento: ${effectivePaymentSummary}`,
        `Data: ${saleDate ? formatDate(new Date(`${saleDate}T12:00:00`)) : "hoje"}`,
      ].join(" · ") + `.${amount < 1000 ? " Valor abaixo de R$ 1.000: confira se é o valor completo da venda." : ""}${!isEditing && !isHistorical ? " Esta venda não gera contrato; use “Iniciar venda” para gerar o contrato." : ""}`,
      confirmLabel: isEditing ? "Salvar venda" : "Registrar venda",
      danger: false,
    });
    if (!confirmed) return;
    const formData = new FormData(form);
    if (isEditingStock) {
      if (editStructuredActive) {
        formData.set("payments", JSON.stringify(editSelectedPayments));
        formData.set("paymentMethod", effectivePaymentSummary);
        const earlyPayload = buildEarlyReleasePayload(
          editEarlyReleaseDraft,
          amount,
          editSelectedPayments,
        );
        if (earlyPayload) {
          formData.set("earlyRelease", JSON.stringify(earlyPayload));
        } else {
          formData.delete("earlyRelease");
        }
      } else {
        formData.delete("payments");
        formData.delete("earlyRelease");
        formData.set("paymentMethod", paymentMethod);
      }
      if (editVehicleMissingPlate) {
        formData.set("plate", normalizePlate(plate));
      } else {
        formData.delete("plate");
      }
      formData.set("chassis", editChassis);
      formData.set("renavam", editRenavam);
      if (!isNewCustomer || customerName.trim() || phone.trim()) {
        formData.set("customerName", customerName);
        formData.set("customerPhone", phone);
        formData.set("customerCpf", editCustomerCpf);
        formData.set("customerRg", editCustomerRg);
        formData.set("customerAddress", editCustomerAddress);
      }
    }

    startTransition(async () => {
      const result = isEditing
        ? await adminMutation(() => updateSale(formData))
        : await adminMutation(() => createSale(formData));
      setErrors(result.fieldErrors ?? {});
      const first = Object.keys(result.fieldErrors ?? {})[0];
      if (first) focusAdminError(form, first);

      if (result.ok) {
        toast.success(result.message);
        setDirty(false);
        if (isEditing && editingId && contractPanelOpen) {
          try {
            const refreshed = await getAdminSaleById(editingId);
            if (refreshed) {
              const hydrated = hydrateSale(refreshed);
              setRows((current) =>
                current.some((item) => item.id === hydrated.id)
                  ? current.map((item) =>
                      item.id === hydrated.id ? hydrated : item,
                    )
                  : [hydrated, ...current],
              );
            }
          } catch {
            // Mantém o card aberto; router.refresh() abaixo sincroniza a lista.
          }
          router.refresh();
        } else {
          form.reset();
          resetForm();
          setOpen(false);
          router.refresh();
        }
      } else {
        toast.error(result.message);
      }
    });
  }

  function handleCancelSale() {
    if (!cancelTarget) return;
    const target = cancelTarget;
    startTransition(async () => {
      const result = await adminMutation(() =>
        deleteSale(target.id, new Date(target.updatedAt).toISOString()),
      );
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
      setCancelTarget(null);
    });
  }

  return (
    <div className="space-y-5">
      {confirmDialog}
      {deepLinkNotice ? (
        <p
          role="status"
          aria-live="polite"
          className="border border-brand/40 bg-brand/10 p-3 text-sm text-cream"
        >
          {deepLinkNotice}
        </p>
      ) : null}
      {open ? (
        <Card title={isEditing ? "Editar venda" : "Registrar venda"}>
          <form
            onSubmit={handleSubmit}
            onChange={() => setDirty(true)}
            className="space-y-4"
            noValidate
          >
            <fieldset disabled={isPending} className="min-w-0 space-y-4">
              <input type="hidden" name="source" value={source} />
              {isEditing ? (
                <>
                  <input type="hidden" name="saleId" value={editingId} />
                  <input
                    type="hidden"
                    name="expectedUpdatedAt"
                    value={
                      editingSale
                        ? new Date(editingSale.updatedAt).toISOString()
                        : ""
                    }
                  />
                </>
              ) : null}

              {!isEditing ? (
                <p className="text-xs uppercase tracking-wider text-muted">Venda histórica</p>
              ) : (
                <p className="text-xs uppercase tracking-wider text-muted">
                  {isHistorical ? "Venda histórica" : "Venda do estoque"}
                </p>
              )}
              <p className="text-xs text-muted">
                {isHistorical
                  ? "Para negócios feitos antes do site: informe carro, placa e valor. Cliente é opcional; se informar, preencha nome e telefone."
                  : "Ajuste os dados desta venda do estoque. Cliente é opcional."}{" "}
                {isHistorical ? (
                  <Link href="/admin/vendas/nova" className="text-brand underline">
                    Vendeu um carro do estoque? Use Iniciar venda (gera contrato).
                  </Link>
                ) : null}
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                {isHistorical ? (
                  <>
                    <Field label="Marca" required error={errors.brand}>
                      <input
                        name="brand"
                        value={brand}
                        onChange={(event) => setBrand(event.target.value)}
                        placeholder="Ex.: Volkswagen"
                        className={inputClass}
                        autoComplete="off"
                      />
                    </Field>
                    <Field label="Modelo" required error={errors.model}>
                      <input
                        name="model"
                        value={model}
                        onChange={(event) => setModel(event.target.value)}
                        placeholder="Ex.: Gol"
                        className={inputClass}
                        autoComplete="off"
                      />
                    </Field>
                    <Field
                      label="Placa"
                      required
                      error={errors.plate}
                      hint="Uso interno — não aparece no site."
                    >
                      <input
                        name="plate"
                        value={plate}
                        onChange={(event) =>
                          setPlate(formatPlateInput(event.target.value))
                        }
                        placeholder="ABC1D23"
                        className={inputClass}
                        autoComplete="off"
                      />
                    </Field>
                    <Field label="Ano modelo" error={errors.yearModel}>
                      <input
                        name="yearModel"
                        inputMode="numeric"
                        value={yearModel}
                        onChange={(event) => setYearModel(event.target.value)}
                        placeholder="Ex.: 2019"
                        className={inputClass}
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field
                      label="Veículo vendido"
                      required
                      error={errors.vehicleId}
                      className="sm:col-span-2"
                      as="div"
                    >
                      <SearchSelect
                        name="vehicleId"
                        value={vehicleId}
                        selectedLabel={
                          pickedVehicle ? vehicleOptionLabel(pickedVehicle) : ""
                        }
                        enabled={open && !isHistorical}
                        placeholder="Busque por marca, modelo ou placa"
                        emptyText="Nenhum veículo sem venda"
                        loadOptions={loadVehicleOptions}
                        onChange={(id, item) => {
                          setVehicleId(id);
                          if (item) {
                            setDirty(true);
                            setPickedVehicle(item);
                            setPrice(moneyInput(item.price));
                            setPlate(item.plate ? formatPlateDisplay(item.plate) : "");
                            setEditChassis(item.chassis ?? "");
                            setEditRenavam(item.renavam ?? "");
                          } else {
                            setPickedVehicle(null);
                          }
                        }}
                      />
                    </Field>
                    {isEditingStock ? (
                      <div
                        className={
                          editVehicleMissingPlate
                            ? "grid gap-3 sm:col-span-2 sm:grid-cols-3"
                            : "grid gap-3 sm:col-span-2 sm:grid-cols-2"
                        }
                      >
                        {editVehicleMissingPlate ? (
                          <Field
                            label="Placa do veículo"
                            required
                            error={errors.plate}
                            hint="Obrigatória neste carro sem placa cadastrada. Também será salva no cadastro."
                          >
                            <input
                              name="plate"
                              data-sale-field="plate"
                              maxLength={8}
                              value={formatPlateInput(plate)}
                              onChange={(event) => {
                                setPlate(formatPlateInput(event.target.value));
                                setDirty(true);
                              }}
                              placeholder="ABC1D23 ou ABC-1234"
                              className={inputClass}
                              autoComplete="off"
                            />
                          </Field>
                        ) : null}
                        <Field label="Chassi" error={errors.chassis}>
                          <input
                            name="chassis"
                            value={editChassis}
                            onChange={(event) => {
                              setEditChassis(event.target.value);
                              setDirty(true);
                            }}
                            className={inputClass}
                            autoComplete="off"
                          />
                        </Field>
                        <Field label="RENAVAM" error={errors.renavam}>
                          <input
                            name="renavam"
                            value={editRenavam}
                            onChange={(event) => {
                              setEditRenavam(event.target.value);
                              setDirty(true);
                            }}
                            className={inputClass}
                            autoComplete="off"
                          />
                        </Field>
                      </div>
                    ) : null}
                  </>
                )}

                <Field
                  label="Valor da venda (R$)"
                  required
                  error={errors.salePrice}
                  hint={
                    liveFinance
                      ? `Investido ${formatCurrencyBRL(liveFinance.invested)} · ${liveFinance.margin >= 0 ? "lucro" : "prejuízo"} ${formatCurrencyBRL(liveFinance.margin)}`
                      : !isHistorical && selectedVehicle?.consigned
                        ? `${CONSIGNED_LABEL}: sem custo da loja, lucro N/A.`
                        : isHistorical
                          ? "Valor pelo qual o veículo foi vendido."
                          : "Preenchido com o preço do anúncio; ajuste se houve desconto."
                  }
                >
                  <input
                    name="salePrice"
                    inputMode="decimal"
                    value={price}
                    onChange={(event) =>
                      setPrice(moneyTyping(event.target.value))
                    }
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>

                <Field
                  label="Cliente"
                  hint="Opcional — busque pelo nome ou deixe em sem cliente."
                  error={errors.customerId}
                  as="div"
                >
                  <SearchSelect
                    name="customerId"
                    value={customerId}
                    selectedLabel={
                      pickedCustomer ? customerOptionLabel(pickedCustomer) : ""
                    }
                    enabled={open}
                    placeholder="Busque por nome, telefone ou CPF"
                    emptyText="Nenhum cliente encontrado"
                    noneOption={NEW_CUSTOMER_OPTION}
                    loadOptions={loadCustomerOptions}
                    onChange={(id, item) => {
                      setCustomerId(id);
                      setDirty(true);
                      setPickedCustomer(item);
                      if (item) {
                        setCustomerName(
                          item.name !== "Não informado" ? item.name : "",
                        );
                        setPhone(item.phone ? formatPhoneBR(item.phone) : "");
                        setEditCustomerCpf(item.cpf ? formatCpfBR(item.cpf) : "");
                        setEditCustomerRg(item.rg ?? "");
                        setEditCustomerAddress(item.address ?? "");
                      } else {
                        setCustomerName("");
                        setPhone("");
                        setEditCustomerCpf("");
                        setEditCustomerRg("");
                        setEditCustomerAddress("");
                      }
                    }}
                  />
                </Field>

                {isEditingStock ? (
                  <div className="space-y-2 rounded border border-white/15 bg-asphalt/30 p-3 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-xs font-semibold uppercase tracking-wider text-cream/85">
                        Forma de pagamento
                      </span>
                      {editCtxLoading ? (
                        <span className="text-xs text-muted">
                          Carregando formas salvas…
                        </span>
                      ) : null}
                    </div>
                    <SalePaymentEditor
                      payments={editPayments}
                      selectedPayments={editSelectedPayments}
                      signal={editSignal}
                      paymentTotal={editPaymentTotal}
                      totalNumber={editTotalNumber}
                      hasReservedSignal={Boolean(editLockedSignal)}
                      lockedSignal={editLockedSignal}
                      lockedPromissory={editLockedPromissory}
                      disabled={isPending || editCtxLoading}
                      legacyNotice={
                        !editCtxLoading && !editStructuredActive
                          ? `Pagamento atual (registro anterior): ${paymentMethod || "Não informado"}. Selecione uma ou mais formas abaixo para editar no modo dividido ou mantenha assim para alterar apenas os demais campos.`
                          : null
                      }
                      moneyField={editMoneyField}
                      onToggle={toggleEditPayment}
                      updatePayment={updateEditPayment}
                      onUseRemaining={useRemainingForEditPayment}
                    />
                    {errors.paymentMethod ? (
                      <p role="alert" className="text-xs text-red-400">
                        {errors.paymentMethod}
                      </p>
                    ) : null}
                    <SaleEarlyReleaseSection
                      draft={editEarlyReleaseDraft}
                      totalNumber={editTotalNumber}
                      selectedPayments={editSelectedPayments}
                      defaultReleaseDate={saleDate}
                      disabled={isPending || editCtxLoading}
                      onChange={(next) => {
                        setEditEarlyReleaseDraft(next);
                        setDirty(true);
                      }}
                      onUpdateCreditLetterTotal={(totalLetterAmount) =>
                        updateEditPayment("carta_credito", { totalLetterAmount })
                      }
                    />
                    {errors.earlyRelease ? (
                      <p role="alert" className="text-xs text-red-400">
                        {errors.earlyRelease}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <Field
                    label="Forma de pagamento"
                    required={!isHistorical}
                    error={errors.paymentMethod}
                    hint={
                      isHistorical
                        ? "Opcional — se vazio, fica como Histórico."
                        : undefined
                    }
                  >
                    <select
                      key={`payment-${source}-${editingId ?? "new"}`}
                      name="paymentMethod"
                      className={inputClass}
                      value={paymentMethod}
                      onChange={(event) => setPaymentMethod(event.target.value)}
                    >
                      <option value="">
                        {isHistorical ? "Histórico (padrão)" : "Selecione"}
                      </option>
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                      {paymentMethod &&
                      !(PAYMENT_METHODS as readonly string[]).includes(
                        paymentMethod,
                      ) ? (
                        <option value={paymentMethod}>{paymentMethod}</option>
                      ) : null}
                    </select>
                  </Field>
                )}

                {isNewCustomer || (isEditingStock && pickedCustomer) ? (
                  <>
                    <Field label="Nome do cliente" error={errors.customerName}>
                      <input
                        name="customerName"
                        value={customerName}
                        onChange={(event) =>
                          setCustomerName(event.target.value)
                        }
                        placeholder={isNewCustomer ? "Opcional" : ""}
                        className={inputClass}
                      />
                    </Field>
                    <Field
                      label="Telefone do cliente"
                      error={errors.customerPhone}
                    >
                      <input
                        name="customerPhone"
                        inputMode="tel"
                        value={phone}
                        onChange={(event) =>
                          setPhone(formatPhoneBR(event.target.value))
                        }
                        placeholder={isNewCustomer ? "Opcional" : ""}
                        className={inputClass}
                      />
                    </Field>
                    {isEditingStock ? (
                      <>
                        <Field label="CPF" error={errors.customerCpf}>
                          <input
                            name="customerCpf"
                            inputMode="numeric"
                            value={editCustomerCpf}
                            onChange={(event) => {
                              setEditCustomerCpf(formatCpfBR(event.target.value));
                              setDirty(true);
                            }}
                            placeholder="Opcional"
                            className={inputClass}
                          />
                        </Field>
                        <Field label="RG" error={errors.customerRg}>
                          <input
                            name="customerRg"
                            value={editCustomerRg}
                            onChange={(event) => {
                              setEditCustomerRg(event.target.value);
                              setDirty(true);
                            }}
                            placeholder="Opcional"
                            className={inputClass}
                          />
                        </Field>
                        <Field
                          label="Endereço do comprador"
                          className="sm:col-span-2"
                        >
                          <input
                            name="customerAddress"
                            value={editCustomerAddress}
                            onChange={(event) => {
                              setEditCustomerAddress(event.target.value);
                              setDirty(true);
                            }}
                            placeholder="Opcional"
                            className={inputClass}
                          />
                        </Field>
                      </>
                    ) : null}
                  </>
                ) : null}

                <Field label="Data da venda" error={errors.saleDate}>
                  <input
                    type="date"
                    name="saleDate"
                    max={todayInputValue()}
                    value={saleDate}
                    onChange={(event) => setSaleDate(event.target.value)}
                    className={inputClass}
                  />
                </Field>

                <Field
                  label="Vendedor"
                  hint="Nome do vendedor responsável (opcional)."
                >
                  <input
                    name="sellerName"
                    value={sellerName}
                    onChange={(event) => {
                      setSellerName(event.target.value);
                      setDirty(true);
                    }}
                    placeholder="Ex.: Lucas, Carlos..."
                    className={inputClass}
                  />
                </Field>

                <Field
                  label="Comissão (R$)"
                  hint="Comissão em R$ (opcional)."
                >
                  <input
                    name="commission"
                    inputMode="decimal"
                    value={commission}
                    onChange={(event) => {
                      setCommission(moneyTyping(event.target.value));
                      setDirty(true);
                    }}
                    placeholder="Ex.: 1.500"
                    className={inputClass}
                  />
                </Field>
              </div>

              <Field
                label={isEditingStock ? "Observações da negociação" : "Observações"}
                hint={
                  isEditingStock
                    ? "Sai no contrato (cláusula de condições adicionais) e no recibo. Metadados de vendedor/comissão não vão para o PDF."
                    : undefined
                }
              >
                <textarea
                  name="notes"
                  rows={3}
                  maxLength={3000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Detalhes da negociação, entrada, troca, prazos..."
                  className={`${inputClass} resize-y`}
                />
              </Field>

              <div className="flex flex-col-reverse gap-2 border-t border-white/10 pt-4 sm:flex-row sm:flex-wrap">
                <button
                  type="submit"
                  disabled={isPending}
                  className={`${btn.primary} w-full sm:w-auto`}
                >
                  {isPending
                    ? isEditing
                      ? "Salvando..."
                      : "Registrando..."
                    : isEditing
                      ? "Salvar alterações"
                      : "Registrar venda"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      dirty &&
                      !(await confirmDiscard(confirmAction, "desta venda"))
                    )
                      return;
                    setDirty(false);
                    setOpen(false);
                    resetForm();
                  }}
                  className={`${btn.outline} w-full sm:w-auto`}
                >
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
          {isEditing && !isHistorical && editingSale ? (
            <SaleContractReissue
              key={editingSale.id}
              saleId={editingSale.id}
              saleUpdatedAt={new Date(editingSale.updatedAt).toISOString()}
              defaultOpen={contractAutoOpenSaleId === editingSale.id}
              autoFocusSummary={contractAutoOpenSaleId === editingSale.id}
              hasUnsavedSaleChanges={dirty}
              onConsumeAutoOpen={() => setContractAutoOpenSaleId(null)}
              onOpenChange={setContractPanelOpen}
            />
          ) : null}
        </Card>
      ) : (
        <SalesToolbar
          period={period}
          periods={PERIODS}
          onPeriodChange={handlePeriodChange}
          paymentFilter={paymentFilter}
          paymentMethods={SALES_PAYMENT_FILTER_OPTIONS}
          onPaymentFilterChange={handlePaymentFilterChange}
          sellerFilter={sellerFilter}
          sellerOptions={sellerOptions}
          hasUnassignedSellers={hasUnassignedSellers}
          onSellerFilterChange={handleSellerFilterChange}
          onlyLowPrice={onlyLowPrice}
          reviewCount={reviewCount}
          onToggleLowPrice={handleToggleLowPrice}
          term={term}
          query={query}
          onTermChange={setTerm}
          onSearchSubmit={handleSearchSubmit}
          onClearQuery={handleClearQuery}
          onClearAllFilters={handleClearAllFilters}
          showClearButton={rows.length > 0}
          total={total}
          periodRevenue={periodTotal}
          exporting={exporting}
          onExportCsv={() => void handleExportCsv()}
          onOpenHistoricalForm={() => {
            setSource("historica");
            setVehicleId("");
            setPaymentMethod("Histórico");
            setOpen(true);
          }}
        />
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={<IconCash className="h-12 w-12" />}
          title={
            hasActiveFilters
              ? "Nenhuma venda neste filtro"
              : "Nenhuma venda registrada"
          }
          description={
            hasActiveFilters
              ? "Tente outro período, pagamento, vendedor ou busca, ou limpe os filtros para ver todo o histórico."
              : "Registre vendas do estoque ou históricas para acompanhar faturamento."
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearAllFilters}
                className={btn.outline}
              >
                Limpar filtros
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="lg:overflow-x-auto lg:border lg:border-white/10">
            <table className="block w-full text-left text-sm lg:table">
              <caption className="sr-only">Lista de vendas registradas</caption>
              <thead className="hidden bg-ink text-xs uppercase tracking-wider text-muted lg:table-header-group">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Veículo
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Cliente
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Pagamento
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Vendedor
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Valor
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="block space-y-3 lg:table-row-group lg:space-y-0">
                {rows.map((sale) => {
                  const wa = customerPhoneDigits(sale.customer);
                  const finance = saleFinance(sale.salePrice, sale.vehicle);
                  const seller = extractSaleSellerOrNull(sale);
                  const showComm = hasSaleCommission(sale);
                  const commValue = showComm
                    ? extractSaleRealCommission(sale)
                    : 0;
                  const cleanNotes = cleanSaleNotes(sale.notes);
                  const parsedPayment = parseSalePaymentChips(sale.paymentMethod);
                  const hasDetails =
                    parsedPayment.hasExpandableDetails || Boolean(cleanNotes);
                  const isExpanded = expandedSaleIds.includes(sale.id);
                  const detailsId = `sale-details-${sale.id}`;
                  const isLowPrice = sale.salePrice < 1000;

                  return (
                    <Fragment key={sale.id}>
                      <tr
                        data-sale-row={sale.id}
                        className="block border border-white/10 bg-ink/50 p-4 transition lg:table-row lg:border-0 lg:border-t lg:border-white/10 lg:bg-transparent lg:p-0 lg:hover:bg-white/[0.04]"
                      >
                        {/* 1. Veículo + Data */}
                        <td className="block border-b border-white/10 pb-3 lg:table-cell lg:max-w-[185px] lg:border-b-0 lg:px-3 lg:py-3 lg:align-top">
                          <div className="min-w-0">
                            {sale.vehicle.historical ? (
                              <p className="font-display text-base font-semibold text-cream lg:font-body lg:text-sm lg:font-medium">
                                {sale.vehicle.brand} {sale.vehicle.model}
                              </p>
                            ) : (
                              <Link
                                href={`/admin/veiculos/${sale.vehicle.id}?view=operacao`}
                                className="-my-2 inline-flex min-h-[44px] items-center font-display text-base font-semibold text-cream transition hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:-my-1.5 lg:font-body lg:text-sm lg:font-medium"
                              >
                                {sale.vehicle.brand} {sale.vehicle.model}
                              </Link>
                            )}
                            <p className="mt-0.5 text-xs text-muted">
                              <span>{formatDate(sale.saleDate)}</span>
                              {sale.vehicle.yearModel > 0
                                ? ` · ${sale.vehicle.yearModel}`
                                : ""}
                              {sale.vehicle.plate
                                ? ` · ${formatPlateDisplay(sale.vehicle.plate)}`
                                : ""}
                            </p>
                            {sale.vehicle.historical || sale.vehicle.consigned ? (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {sale.vehicle.historical ? (
                                  <span className="inline-flex items-center border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] text-cream/80">
                                    Histórica
                                  </span>
                                ) : null}
                                {sale.vehicle.consigned ? (
                                  <span className="inline-flex items-center border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[11px] text-sky-300">
                                    {CONSIGNED_LABEL}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </td>

                        {/* 2. Cliente */}
                        <td className="flex items-baseline justify-between gap-3 py-2 text-xs lg:table-cell lg:max-w-[165px] lg:px-3 lg:py-3 lg:align-top lg:text-sm">
                          <span className="shrink-0 text-muted lg:hidden">
                            Cliente
                          </span>
                          <div className="min-w-0 text-right lg:text-left">
                            {sale.customer ? (
                              <>
                                <Link
                                  href="/admin/clientes"
                                  className="inline-flex min-h-[44px] items-center font-medium text-cream transition hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:-my-1.5"
                                >
                                  <span className="line-clamp-2 break-words">
                                    {sale.customer.name}
                                  </span>
                                </Link>
                                {sale.customer.phone ? (
                                  <p className="text-xs text-muted">
                                    {formatPhoneBR(sale.customer.phone)}
                                  </p>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-muted">Não informado</span>
                            )}
                          </div>
                        </td>

                        {/* 3. Pagamento (chips curtos + botão Detalhes) */}
                        <td className="block border-t border-white/5 py-2.5 lg:table-cell lg:max-w-[215px] lg:border-t-0 lg:px-3 lg:py-3 lg:align-top">
                          <span className="mb-1.5 block text-xs text-muted lg:hidden">
                            Pagamento
                          </span>
                          <SalesPaymentTags
                            paymentMethod={sale.paymentMethod}
                            missingContract={missingContract(sale)}
                            extraNotes={cleanNotes}
                            detailsId={detailsId}
                            isExpanded={isExpanded}
                            onToggleExpand={() => toggleExpandedSale(sale.id)}
                          />
                        </td>

                        {/* 4. Vendedor */}
                        <td className="flex items-baseline justify-between gap-3 border-t border-white/5 py-2 text-xs lg:table-cell lg:max-w-[140px] lg:border-t-0 lg:px-3 lg:py-3 lg:align-top">
                          <span className="shrink-0 text-muted lg:hidden">
                            Vendedor
                          </span>
                          <div className="min-w-0 text-right lg:text-left">
                            {seller ? (
                              <p className="line-clamp-2 break-words font-medium text-cream">
                                {seller}
                              </p>
                            ) : (
                              <span className="text-muted">
                                <span className="lg:hidden">Sem vendedor</span>
                                <span className="hidden lg:inline">—</span>
                              </span>
                            )}
                            {showComm ? (
                              <p
                                className="text-xs tabular-nums text-muted"
                                title="Comissão da venda"
                              >
                                +{formatCurrencyBRL(commValue)}
                              </p>
                            ) : null}
                          </div>
                        </td>

                        {/* 5. Valor & Lucro */}
                        <td className="flex items-baseline justify-between gap-3 border-t border-white/5 py-2 text-xs lg:table-cell lg:whitespace-nowrap lg:border-t-0 lg:px-3 lg:py-3 lg:align-top lg:text-sm">
                          <span className="shrink-0 text-muted lg:hidden">
                            Valor
                          </span>
                          <div className="text-right lg:text-left">
                            <p className="font-display text-sm font-semibold tabular-nums text-cream lg:font-body">
                              {formatCurrencyBRL(sale.salePrice)}
                            </p>
                            {finance ? (
                              <p
                                className={`text-xs font-normal tabular-nums ${
                                  finance.margin >= 0
                                    ? "text-emerald-300"
                                    : "text-red-400"
                                }`}
                                title="Lucro apurado"
                              >
                                {finance.margin >= 0 ? "+" : ""}
                                {formatCurrencyBRL(finance.margin)}
                              </p>
                            ) : null}
                            {isLowPrice ? (
                              <p className="mt-0.5 text-[11px] font-medium text-red-400">
                                Conferir (&lt; R$ 1.000)
                              </p>
                            ) : null}
                          </div>
                        </td>

                        {/* 6. Ações */}
                        <td className="block border-t border-white/10 pt-3 lg:table-cell lg:whitespace-nowrap lg:border-t-0 lg:px-3 lg:py-2.5 lg:align-middle">
                          <SalesRowActions
                            waDigits={wa}
                            isHistorical={sale.vehicle.historical}
                            missingContract={missingContract(sale)}
                            onEdit={() => void startEdit(sale)}
                            onOpenContract={() => openSaleContract(sale)}
                            onRequestDelete={() => setCancelTarget(sale)}
                          />
                        </td>
                      </tr>

                      {hasDetails ? (
                        <tr
                          id={detailsId}
                          hidden={!isExpanded}
                          data-sale-details={sale.id}
                          className={
                            isExpanded
                              ? "-mt-3 block border-x border-b border-white/10 bg-asphalt/75 px-4 py-3 text-xs lg:mt-0 lg:table-row lg:border-0 lg:border-t lg:border-white/5"
                              : "hidden"
                          }
                        >
                          <td
                            colSpan={6}
                            className="block space-y-2 lg:table-cell lg:px-4 lg:py-3"
                          >
                            <div>
                              <p className="font-display text-[11px] font-semibold uppercase tracking-wider text-muted">
                                Detalhamento do pagamento
                              </p>
                              <ul className="mt-1 space-y-1 text-cream/90">
                                {parsedPayment.chips.map((chip) => (
                                  <li
                                    key={chip.key}
                                    className="break-words leading-relaxed"
                                  >
                                    • {chip.rawSegment || chip.chipText}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            {cleanNotes ? (
                              <div>
                                <p className="font-display text-[11px] font-semibold uppercase tracking-wider text-muted">
                                  Observações
                                </p>
                                <p className="mt-0.5 break-words leading-relaxed text-cream/85">
                                  {cleanNotes}
                                </p>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMore ? (
            <InfiniteSentinel
              onVisible={() => void loadMoreSales()}
              disabled={loadingMore || loadError}
            >
              {loadingMore ? (
                <p className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted">
                  <span
                    className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-brand border-r-transparent"
                    aria-hidden="true"
                  />
                  Carregando mais vendas…
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadMoreSales()}
                  className="min-h-[44px] border border-white/15 px-4 text-xs uppercase tracking-wider text-cream transition hover:border-brand"
                >
                  Carregar mais
                </button>
              )}
            </InfiniteSentinel>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Desfazer venda"
        description={
          cancelTarget
            ? cancelTarget.vehicle.historical
              ? `A venda histórica de ${cancelTarget.vehicle.brand} ${cancelTarget.vehicle.model} será desfeita.`
              : `A venda de ${cancelTarget.vehicle.brand} ${cancelTarget.vehicle.model} será desfeita e o veículo volta para o estoque como disponível.`
            : undefined
        }
        confirmLabel="Desfazer venda"
        danger
        loading={isPending}
        onCancel={() => setCancelTarget(null)}
        onConfirm={handleCancelSale}
      />
    </div>
  );
}
