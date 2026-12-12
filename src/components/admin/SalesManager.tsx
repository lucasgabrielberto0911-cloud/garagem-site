"use client";
import { normalizeAdminPhone } from "@/lib/admin-phone";
import { formatAdminMoney as formatCurrencyBRL } from "@/lib/admin-money";
import { normalizeSalesQuery } from "@/lib/admin-sales-search";

import { moneyInput, moneyTyping, parseMoneyBR } from "@/lib/admin-money";
import { adminDate, localDateInput } from "@/lib/admin-date";
import { exportAdminCsv } from "@/lib/admin-export-client";
import Link from "next/link";
import { useUnsavedChangesWarning } from "@/components/admin/useUnsavedChangesWarning";
import { adminMutation } from "@/lib/admin-mutation";
import { focusAdminError } from "@/lib/admin-form-focus";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { confirmDiscard, useConfirmDialog } from "@/components/admin/useConfirmDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { InfiniteSentinel } from "@/components/InfiniteSentinel";
import {
  IconCash,
  IconDownload,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@/components/admin/icons";
import { IconWhatsApp } from "@/components/site/icons";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  btn,
  iconTap,
  inputClass,
  mobileActionCell,
} from "@/components/admin/ui";
import { SearchSelect } from "@/components/admin/SearchSelect";
import { SaleContractReissue } from "@/components/admin/SaleContractReissue";
import {
  createSale,
  deleteSale,
  getAdminSaleById,
  updateSale,
} from "@/app/admin/vendas/actions";
import {
  extractSaleCommission,
  hasSaleCommission,
  extractSaleSeller,
} from "@/lib/sales-goals";
import {
  formatPhoneBR,
  formatPlateDisplay,
  formatPlateInput,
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

export function SalesManager({
  sales,
  salesTotal,
  pageSize,
  period,
  periodRevenue,
  query = "",
  initialSaleId,
  initialOpenContract = false,
}: {
  sales: SaleRow[];
  salesTotal: number;
  pageSize: number;
  period: Period;
  periodRevenue: number;
  query?: string;
  initialSaleId?: string;
  initialOpenContract?: boolean;
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const router = useRouter();
  const [exporting, setExporting] = useState(false);
  const [term, setTerm] = useState(query);
  const [paymentFilter, setPaymentFilter] = useState("");
  const [sellerFilter, setSellerFilter] = useState("");
  const [dirty, setDirty] = useState(false);
  const [rows, setRows] = useState(() => sales.map(hydrateSale));
  const [total, setTotal] = useState(salesTotal);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const loadingRef = useRef(false);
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
  const isNewCustomer = customerId === "" || customerId === "novo";
  const editingSale = isEditing
    ? (rows.find((sale) => sale.id === editingId) ?? null)
    : null;

  useUnsavedChangesWarning(dirty && open);

  const selectedVehicle = pickedVehicle;

  const sellerOptions = Array.from(
    new Set(rows.map((sale) => extractSaleSeller(sale))),
  ).sort((a, b) => {
    if (a === "Geral") return 1;
    if (b === "Geral") return -1;
    return a.localeCompare(b, "pt-BR");
  });

  const filteredSales = rows.filter((sale) => {
    if (paymentFilter && sale.paymentMethod !== paymentFilter) return false;
    if (sellerFilter && extractSaleSeller(sale) !== sellerFilter) return false;
    return true;
  });

  const hasMore = rows.length < total;

  async function loadMoreSales() {
    if (loadingRef.current || !hasMore) return;
    loadingRef.current = true;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const nextPage = page + 1;
      const response = await fetch(
        `/api/admin/vendas?page=${nextPage}&pageSize=${pageSize}&period=${period}&q=${encodeURIComponent(query)}`,
      );
      if (!response.ok) throw new Error("fetch");
      const data = (await response.json()) as {
        sales?: SaleRow[];
        total?: number;
      };
      const incoming = (data.sales ?? []).map(hydrateSale);
      setTotal(data.total ?? total);
      setRows((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...incoming.filter((item) => !seen.has(item.id))];
      });
      setPage(nextPage);
    } catch {
      setLoadError(true);
      toast.error("Não foi possível carregar mais vendas.");
    } finally {
      loadingRef.current = false;
      setLoadingMore(false);
    }
  }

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
    setPrice(moneyInput(sale.salePrice));
    setCustomerId(sale.customer?.id ?? "novo");
    setPickedCustomer(sale.customer);
    setCustomerName(
      sale.customer && sale.customer.name !== "Não informado"
        ? sale.customer.name
        : "",
    );
    setPhone(sale.customer?.phone ? formatPhoneBR(sale.customer.phone) : "");
    setPaymentMethod(sale.paymentMethod);
    const seller = extractSaleSeller(sale);
    setSellerName(seller !== "Geral" ? seller : "");
    const comm = extractSaleCommission(sale);
    setCommission(comm ? moneyInput(comm) : "");
    setSaleDate(dateInputFrom(new Date(sale.saleDate)));
    setNotes(sale.notes ?? "");
    setErrors({});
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
      if (!plate.trim() || !isValidPlate(normalizePlate(plate))) problems.plate = "Informe a placa completa (ABC1D23 ou ABC-1234).";
    } else if (!vehicleId) {
      problems.vehicleId = "Escolha o veículo vendido.";
    }
    if (amount == null || amount <= 0) problems.salePrice = "Informe o valor em reais, por exemplo 35.000,50.";
    if (!isHistorical && !paymentMethod) problems.paymentMethod = "Escolha a forma de pagamento.";
    if (isNewCustomer && (customerName.trim() || phone.trim())) {
      if (!customerName.trim()) problems.customerName = "Informe o nome do cliente, ou apague o telefone para registrar sem cliente.";
      if (!normalizeAdminPhone(phone)) problems.customerPhone = "Telefone incompleto: informe com DDD (10 ou 11 dígitos).";
    }
    const problemNames = Object.keys(problems);
    if (problemNames.length > 0 || amount == null) {
      setErrors(problems);
      focusAdminError(form, problemNames[0]);
      toast.error(problemNames.length === 1 ? "Corrija o campo destacado." : `Corrija os ${problemNames.length} campos destacados.`);
      return;
    }
    setErrors({});
    const vehicleLabel = isHistorical ? `${brand} ${model}` : selectedVehicle ? `${selectedVehicle.brand} ${selectedVehicle.model}` : "Veículo selecionado";
    const buyerLabel = isNewCustomer ? customerName.trim() || "sem cliente" : pickedCustomer?.name ?? "cliente selecionado";
    const confirmed = await confirmAction({
      title: `${isEditing ? "Salvar" : "Registrar"} venda?`,
      description: [
        `${vehicleLabel} por ${formatCurrencyBRL(amount)}`,
        `Cliente: ${buyerLabel}`,
        `Pagamento: ${paymentMethod || "Histórico"}`,
        `Data: ${saleDate ? formatDate(new Date(`${saleDate}T12:00:00`)) : "hoje"}`,
      ].join(" · ") + `.${amount < 1000 ? " Valor abaixo de R$ 1.000: confira se é o valor completo da venda." : ""}${!isEditing && !isHistorical ? " Esta venda não gera contrato; use “Iniciar venda” para gerar o contrato." : ""}`,
      confirmLabel: isEditing ? "Salvar venda" : "Registrar venda",
      danger: false,
    });
    if (!confirmed) return;
    const formData = new FormData(form);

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
                        } else {
                          setPickedVehicle(null);
                        }
                      }}
                    />
                  </Field>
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
                      } else {
                        setCustomerName("");
                        setPhone("");
                      }
                    }}
                  />
                </Field>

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

                {isNewCustomer ? (
                  <>
                    <Field label="Nome do cliente" error={errors.customerName}>
                      <input
                        name="customerName"
                        value={customerName}
                        onChange={(event) =>
                          setCustomerName(event.target.value)
                        }
                        placeholder="Opcional"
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
                        placeholder="Opcional"
                        className={inputClass}
                      />
                    </Field>
                  </>
                ) : null}

                <Field label="Data da venda" error={errors.saleDate}>
                  <input
                    type="date"
                    name="saleDate"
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

              <Field label="Observações">
                <textarea
                  name="notes"
                  rows={3}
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
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Link href="/admin/vendas/nova" className={`${btn.primary} w-full sm:w-auto`}>
            <IconPlus className="h-4 w-4" />
            Iniciar venda
          </Link>

          <button
            type="button"
            onClick={() => {
              setSource("historica");
              setVehicleId("");
              setPaymentMethod("Histórico");
              setOpen(true);
            }}
            className={`${btn.outline} w-full sm:w-auto`}
          >
            Registrar venda histórica
          </button>

          <>
            <select
              value={period}
              onChange={(event) => {
                const next = event.target.value as Period;
                const params = new URLSearchParams();
                if (next !== "all") params.set("period", next);
                if (query) params.set("q", query);
                router.push(
                  params.toString()
                    ? `/admin/vendas?${params.toString()}`
                    : "/admin/vendas",
                );
              }}
              className={`${inputClass} sm:w-48`}
              aria-label="Filtrar por período"
            >
              {PERIODS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              value={paymentFilter}
              onChange={(event) => setPaymentFilter(event.target.value)}
              className={`${inputClass} sm:w-48`}
              aria-label="Filtrar por forma de pagamento"
            >
              <option value="">Todas as formas</option>
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
            {sellerOptions.length > 0 ? (
              <select
                value={sellerFilter}
                onChange={(event) => setSellerFilter(event.target.value)}
                className={`${inputClass} sm:w-44`}
                aria-label="Filtrar por vendedor"
              >
                <option value="">Todos os vendedores</option>
                {sellerOptions.map((seller) => (
                  <option key={seller} value={seller}>
                    {seller}
                  </option>
                ))}
              </select>
            ) : null}
            <form
              className="flex min-w-0 flex-1 flex-wrap gap-2 sm:flex-nowrap"
              onSubmit={(event) => {
                event.preventDefault();
                const params = new URLSearchParams();
                if (period !== "all") params.set("period", period);
                const next = normalizeSalesQuery(term);
                if (next) params.set("q", next);
                router.push(params.size ? `/admin/vendas?${params}` : "/admin/vendas");
              }}
            >
              <label htmlFor="sales-search" className="sr-only">Buscar venda</label>
              <input id="sales-search" name="q" type="search" maxLength={120} value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Cliente, carro ou placa" className={`${inputClass} min-w-0 flex-1 basis-full sm:basis-auto`} />
              <button type="submit" className={`${btn.outline} flex-1 sm:flex-none`}>Buscar</button>
              {query ? <Link href={period === "all" ? "/admin/vendas" : `/admin/vendas?period=${period}`} className={`${btn.ghost} flex-1 sm:flex-none`}>Limpar busca</Link> : null}
            </form>
            <span className="text-xs text-muted">
              {paymentFilter || sellerFilter
                ? `${filteredSales.length} de ${total} venda(s)`
                : `${total} ${query ? "venda(s) encontrada(s)" : "venda(s)"}`}
              {period !== "all" && !query ? ` · ${formatCurrencyBRL(periodTotal)}` : ""}
            </span>
            <button
              type="button"
              onClick={async () => {
                setExporting(true);
                try {
                  await exportAdminCsv(
                    `/api/admin/export?type=sales&period=${period}&q=${encodeURIComponent(query)}`,
                    `vendas-garagem-${localDateInput()}.csv`,
                  );
                  toast.success("CSV exportado.");
                } catch (error) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : "Falha na exportação.",
                  );
                } finally {
                  setExporting(false);
                }
              }}
              disabled={total === 0 || exporting}
              className={`${btn.outline} w-full sm:w-auto`}
            >
              <IconDownload className="h-4 w-4" />
              {exporting ? "Preparando CSV…" : "Exportar todo o filtro"}
            </button>
          </>
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={<IconCash className="h-12 w-12" />}
          title={
            query ? "Nenhuma venda encontrada" : period === "all"
              ? "Nenhuma venda registrada"
              : "Nenhuma venda neste período"
          }
          description={
            query ? "Tente outro cliente, carro ou placa, ou ajuste o período." : period === "all"
              ? "Registre vendas do estoque ou históricas para acompanhar faturamento."
              : "Troque o período ou volte ao histórico completo."
          }
          action={
            period !== "all" ? (
              <Link href={query ? `/admin/vendas?q=${encodeURIComponent(query)}` : "/admin/vendas"} className={btn.outline}>
                Ver todo o período
              </Link>
            ) : undefined
          }
        />
      ) : filteredSales.length === 0 ? (
        <EmptyState
          icon={<IconCash className="h-12 w-12" />}
          title="Nenhuma venda neste período"
          description="Amplie o filtro de datas para ver o histórico completo."
        />
      ) : (
        <>
          <ul className="space-y-3 lg:hidden">
            {filteredSales.map((sale) => {
              const wa = customerPhoneDigits(sale.customer);
              const finance = saleFinance(sale.salePrice, sale.vehicle);
              return (
                <li
                  key={sale.id}
                  className="overflow-hidden border border-white/10 bg-ink/50"
                >
                  <div className="flex items-start justify-between gap-3 p-4 pb-3">
                    <div className="min-w-0">
                      {sale.vehicle.historical ? (
                        <p className="font-display text-base font-semibold text-cream">
                          {sale.vehicle.brand} {sale.vehicle.model}
                        </p>
                      ) : (
                        <Link
                          href={`/admin/veiculos/${sale.vehicle.id}?view=operacao`}
                          className="-my-2 inline-flex min-h-[44px] items-center font-display text-base font-semibold text-cream"
                        >
                          {sale.vehicle.brand} {sale.vehicle.model}
                        </Link>
                      )}
                      <p className="text-xs text-muted">
                        {sale.vehicle.yearModel > 0
                          ? `${sale.vehicle.yearModel} · `
                          : ""}
                        {formatDate(sale.saleDate)}
                        {sale.vehicle.plate
                          ? ` · ${formatPlateDisplay(sale.vehicle.plate)}`
                          : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-base font-bold text-cream">
                        {formatCurrencyBRL(sale.salePrice)}
                      </p>
                      {finance ? (
                        <p
                          className={`text-xs ${
                            finance.margin >= 0
                              ? "text-emerald-300"
                              : "text-red-400"
                          }`}
                        >
                          {formatCurrencyBRL(finance.margin)}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-1 px-4 pb-3 text-xs text-muted">
                    <p>
                      Cliente:{" "}
                      <span className="text-cream">
                        {sale.customer?.name ?? "Não informado"}
                      </span>
                    </p>
                    {sale.customer?.phone ? (
                      <p>{formatPhoneBR(sale.customer.phone)}</p>
                    ) : null}
                    {sale.notes ? <p className="italic">{sale.notes}</p> : null}
                    {extractSaleSeller(sale) !== "Geral" ? (
                      <p className="text-cream">
                        Vendedor: <span className="font-medium">{extractSaleSeller(sale)}</span>
                      </p>
                    ) : null}
                    {hasSaleCommission(sale) ? (
                      <p className="text-xs text-cream/80">
                        Comissão: {formatCurrencyBRL(extractSaleCommission(sale))}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Badge tone="success">{sale.paymentMethod}</Badge>
                      {sale.vehicle.historical ? (
                        <Badge tone="neutral">Histórica</Badge>
                      ) : null}
                      {missingContract(sale) ? (
                        <Badge tone="brand">Sem contrato</Badge>
                      ) : null}
                      {sale.vehicle.consigned ? (
                        <Badge tone="info">{CONSIGNED_LABEL}</Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/10">
                    {wa ? (
                      <a
                        href={`https://wa.me/55${wa}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={mobileActionCell}
                        aria-label="WhatsApp do cliente"
                      >
                        <IconWhatsApp className="h-4 w-4" />
                        WhatsApp
                      </a>
                    ) : (
                      <span className={`${mobileActionCell} opacity-30`}>
                        <IconWhatsApp className="h-4 w-4" />
                        WhatsApp
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(sale)}
                      className={`${mobileActionCell} border-l border-white/10`}
                      aria-label="Editar venda"
                    >
                      <IconPencil className="h-4 w-4" />
                      Editar
                    </button>
                    {!sale.vehicle.historical ? (
                      <button
                        type="button"
                        onClick={() => openSaleContract(sale)}
                        className={`${mobileActionCell} border-l border-white/10`}
                      >
                        {missingContract(sale) ? "Gerar contrato" : "Ver venda/documentos"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCancelTarget(sale)}
                      className={`${mobileActionCell} border-l border-white/10 text-red-400`}
                      aria-label="Desfazer venda"
                    >
                      <IconTrash className="h-4 w-4" />
                      Desfazer
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-x-auto border border-white/10 lg:block">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-ink text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Data</th>
                  <th className="px-4 py-3 font-medium">Veículo</th>
                  <th className="px-4 py-3 font-medium">Cliente</th>
                  <th className="px-4 py-3 font-medium">Pagamento</th>
                  <th className="px-4 py-3 font-medium">Valor</th>
                  <th className="px-4 py-3 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.map((sale) => {
                  const wa = customerPhoneDigits(sale.customer);
                  const finance = saleFinance(sale.salePrice, sale.vehicle);
                  return (
                    <tr
                      key={sale.id}
                      className="border-t border-white/10 transition hover:bg-white/[0.04]"
                    >
                      <td className="px-4 py-3 text-muted">
                        {formatDate(sale.saleDate)}
                      </td>
                      <td className="px-4 py-2">
                        {sale.vehicle.historical ? (
                          <p className="font-medium text-cream">
                            {sale.vehicle.brand} {sale.vehicle.model}
                          </p>
                        ) : (
                          <Link
                            href={`/admin/veiculos/${sale.vehicle.id}?view=operacao`}
                            className="-my-1.5 inline-flex min-h-[44px] items-center py-1 font-medium text-cream transition hover:text-brand"
                          >
                            {sale.vehicle.brand} {sale.vehicle.model}
                          </Link>
                        )}
                        <p className="text-xs text-muted">
                          {sale.vehicle.yearModel > 0
                            ? `${sale.vehicle.yearModel}`
                            : "—"}
                          {sale.vehicle.plate
                            ? ` · ${formatPlateDisplay(sale.vehicle.plate)}`
                            : ""}
                          {sale.vehicle.historical ? " · Histórica" : ""}
                          {sale.vehicle.consigned
                            ? ` · ${CONSIGNED_LABEL}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-4 py-2">
                        {sale.customer ? (
                          <>
                            <Link
                              href="/admin/clientes"
                              className="-my-1.5 inline-flex min-h-[44px] items-center py-1 font-medium text-cream transition hover:text-brand"
                            >
                              {sale.customer.name}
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
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <Badge tone="success">{sale.paymentMethod}</Badge>
                          {missingContract(sale) ? (
                            <Badge tone="brand">Sem contrato</Badge>
                          ) : null}
                          {extractSaleSeller(sale) !== "Geral" ? (
                            <span className="text-xs text-cream">
                              {extractSaleSeller(sale)}
                            </span>
                          ) : null}
                          {hasSaleCommission(sale) ? (
                            <span className="text-xs text-cream/80">
                              {formatCurrencyBRL(extractSaleCommission(sale))}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {formatCurrencyBRL(sale.salePrice)}
                        {finance ? (
                          <p
                            className={`text-xs font-normal ${
                              finance.margin >= 0
                                ? "text-emerald-300"
                                : "text-red-400"
                            }`}
                          >
                            {formatCurrencyBRL(finance.margin)}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-end gap-1">
                          {wa ? (
                            <a
                              href={`https://wa.me/55${wa}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={iconTap}
                              aria-label="WhatsApp do cliente"
                              title="WhatsApp do cliente"
                            >
                              <IconWhatsApp className="h-4 w-4" />
                            </a>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => startEdit(sale)}
                            className={iconTap}
                            aria-label="Editar venda"
                            title="Editar venda"
                          >
                            <IconPencil className="h-4 w-4" />
                          </button>
                          {!sale.vehicle.historical ? (
                            <button
                              type="button"
                              onClick={() => openSaleContract(sale)}
                              className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-3 py-2 text-xs font-medium text-cream transition touch-manipulation hover:text-brand-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                              title={missingContract(sale) ? "Esta venda não tem contrato: abra a operação do veículo para gerar" : "Documentos desta venda"}
                            >
                              {missingContract(sale) ? "Gerar contrato" : "Ver venda/documentos"}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setCancelTarget(sale)}
                            className={`${iconTap} text-red-400 hover:text-cream`}
                            aria-label="Desfazer venda"
                            title="Desfazer venda"
                          >
                            <IconTrash className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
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
