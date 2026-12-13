"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { SearchSelect } from "@/components/admin/SearchSelect";
import {
  SalePaymentEditor,
  type LockedPromissoryInfo,
  type LockedSignalInfo,
  type MoneyFieldFactory,
} from "@/components/admin/SalePaymentEditor";
import { SalePromissoryPayment } from "@/components/admin/SalePromissoryPayment";
import {
  buildEarlyReleasePayload,
  createInitialEarlyReleaseDraft,
  SaleEarlyReleaseSection,
  type EarlyReleaseDraft,
} from "@/components/admin/SaleEarlyReleaseSection";
import { btn, Card, inputClass } from "@/components/admin/ui";
import {
  type ContractPaymentItem,
  type ContractPaymentMethod,
  sumContractPayments,
} from "@/lib/admin-commercial";
import { localDateInput } from "@/lib/admin-date";
import {
  moneyInput,
  moneyTyping,
  parseMoneyBR,
} from "@/lib/admin-money";
import { formatPhoneBR, formatPlateInput } from "@/lib/format";
import type { AdminRepasseDetail } from "@/lib/admin-repasse";
import {
  DEFAULT_REPASSE_FUEL,
  DEFAULT_REPASSE_TRANSMISSION,
  REPASSE_BUYER_PROFILES,
  REPASSE_CONDITION_MAX,
  REPASSE_FUEL_OPTIONS,
  REPASSE_TRANSMISSION_OPTIONS,
  type RepasseBuyerProfile,
} from "@/lib/repasse";
import {
  formatCpfOrCnpjBR,
  parseRepasseFlowInput,
} from "@/lib/repasse-flow";
import { MAX_PUBLIC_SALE_NOTES_LENGTH } from "@/lib/sale-flow";
import { applyMoneyDraftsToPayments } from "@/lib/sale-flow-validation";
import { extractPublicSaleNotes } from "@/lib/sales-goals";
import {
  createRepasse,
  reissueRepasseContract,
  updateRepasse,
  type RepasseActionResult,
} from "@/app/admin/repasse/actions";

type CustomerOption = {
  id: string;
  label: string;
  name: string;
  phone: string;
  cpf?: string | null;
  rg?: string | null;
  address?: string | null;
};

export type RepasseFormMode = "create" | "edit" | "reissue";

type Props = {
  mode: RepasseFormMode;
  initial?: AdminRepasseDetail | null;
  onSuccess: (result: RepasseActionResult) => void;
  onCancel?: () => void;
};

export function RepasseForm({ mode, initial, onSuccess, onCancel }: Props) {
  const todayIso = useMemo(() => localDateInput(), []);
  const latestContract = initial?.latestContract ?? null;

  const [brand, setBrand] = useState(initial?.vehicle.brand ?? "");
  const [model, setModel] = useState(initial?.vehicle.model ?? "");
  const [version, setVersion] = useState(initial?.vehicle.version ?? "");
  const [year, setYear] = useState(
    initial?.vehicle.year ? String(initial.vehicle.year) : String(new Date().getFullYear() - 5),
  );
  const [yearModel, setYearModel] = useState(
    initial?.vehicle.yearModel
      ? String(initial.vehicle.yearModel)
      : String(new Date().getFullYear() - 5),
  );
  const [color, setColor] = useState(initial?.vehicle.color ?? "");
  const [plate, setPlate] = useState(
    initial?.vehicle.plate ? formatPlateInput(initial.vehicle.plate) : "",
  );
  const [renavam, setRenavam] = useState(initial?.vehicle.renavam ?? "");
  const [chassis, setChassis] = useState(initial?.vehicle.chassis ?? "");
  const [km, setKm] = useState(
    initial?.vehicle.km !== undefined ? String(initial.vehicle.km) : "",
  );
  const [fuel, setFuel] = useState(initial?.vehicle.fuel ?? DEFAULT_REPASSE_FUEL);
  const [transmission, setTransmission] = useState(
    initial?.vehicle.transmission ?? DEFAULT_REPASSE_TRANSMISSION,
  );
  const [conditionNotes, setConditionNotes] = useState(
    initial?.vehicle.description ?? latestContract?.vehicleCondition ?? "",
  );

  const [buyerProfile, setBuyerProfile] = useState<RepasseBuyerProfile>(
    initial?.buyerProfile ?? "consumidor",
  );
  const [isNewCustomer, setIsNewCustomer] = useState(!initial?.customer);
  const [customerId, setCustomerId] = useState(initial?.customer?.id ?? "novo");
  const [customerLabel, setCustomerLabel] = useState(
    initial?.customer
      ? `${initial.customer.name} · ${initial.customer.phone}`
      : "",
  );
  const [customerName, setCustomerName] = useState(initial?.customer?.name ?? "");
  const [customerPhone, setCustomerPhone] = useState(
    initial?.customer?.phone ? formatPhoneBR(initial.customer.phone) : "",
  );
  const [cpf, setCpf] = useState(
    initial?.customer?.cpf ? formatCpfOrCnpjBR(initial.customer.cpf) : "",
  );
  const [rg, setRg] = useState(initial?.customer?.rg ?? "");
  const [address, setAddress] = useState(initial?.customer?.address ?? "");

  const [totalText, setTotalText] = useState(
    initial?.salePrice ? moneyInput(initial.salePrice) : "",
  );
  const [saleDate, setSaleDate] = useState(
    initial?.saleDate ? localDateInput(new Date(initial.saleDate)) : todayIso,
  );

  const [payments, setPayments] = useState<ContractPaymentItem[]>(() => {
    if (latestContract?.payments && latestContract.payments.length > 0) {
      return latestContract.payments;
    }
    if (initial?.salePrice && initial.salePrice > 0) {
      return [{ method: "pix", amount: initial.salePrice }];
    }
    return [{ method: "pix", amount: 0 }];
  });
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [promissoryBusy, setPromissoryBusy] = useState(false);

  const [earlyReleaseDraft, setEarlyReleaseDraft] = useState<EarlyReleaseDraft>(() =>
    createInitialEarlyReleaseDraft(
      latestContract?.earlyRelease ?? null,
      initial?.saleDate ? localDateInput(new Date(initial.saleDate)) : todayIso,
    ),
  );
  const [conditions, setConditions] = useState(
    latestContract?.conditions || extractPublicSaleNotes(initial?.notes ?? ""),
  );

  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const totalNumber = parseMoneyBR(totalText) ?? 0;

  const effectivePayments = useMemo(
    () => applyMoneyDraftsToPayments(payments, moneyDrafts),
    [payments, moneyDrafts],
  );
  const hasSignal = effectivePayments.some((item) => item.method === "sinal");
  const paymentTotal = useMemo(
    () => sumContractPayments(effectivePayments),
    [effectivePayments],
  );

  const lockedSignal: LockedSignalInfo | null = useMemo(() => {
    if (mode === "create" || !initial) return null;
    const sp = initial.signalProtection;
    if (sp.status === "conflict") {
      return { status: "conflict", reason: sp.message };
    }
    if (sp.status === "locked") {
      const receiptNote = sp.receiptNumber
        ? `recibo de sinal nº ${sp.receiptNumber}`
        : "recibo de sinal emitido";
      return {
        status: "locked",
        amount: sp.amount,
        reason: `Sinal preservado automaticamente conforme ${receiptNote}.`,
      };
    }
    return null;
  }, [mode, initial]);

  const lockedPromissory: LockedPromissoryInfo | null = useMemo(() => {
    if (mode === "create" || !initial) return null;
    if (initial.linkedPromissories.length === 0) {
      return {
        status: "unavailable",
        reason:
          "Novas notas promissórias devem ser criadas na aba Promissórias antes de emitir um novo repasse.",
      };
    }
    const totalProm =
      Math.round(
        initial.linkedPromissories.reduce((sum, n) => sum + n.amount, 0) * 100,
      ) / 100;
    return {
      status: "preserved",
      payment: {
        method: "promissoria",
        amount: totalProm,
        noteIds: initial.linkedPromissories.map((n) => n.id),
        notes: initial.linkedPromissories.map((n) => ({
          id: n.id,
          number: n.number,
          amount: n.amount,
          dueDate: n.dueDate,
        })),
      },
      reason: "Promissórias já vinculadas a este repasse são preservadas automaticamente.",
    };
  }, [mode, initial]);

  const hasLinkedPromissories =
    mode !== "create" && Boolean(initial?.linkedPromissories.length);

  const moneyField: MoneyFieldFactory = (key, value, update) => ({
    value:
      key in moneyDrafts
        ? moneyDrafts[key]
        : value && value > 0
          ? moneyInput(value)
          : "",
    onChange: (event) => {
      const typed = moneyTyping(event.target.value);
      setMoneyDrafts((prev) => ({ ...prev, [key]: typed }));
      const parsed = parseMoneyBR(typed);
      if (parsed !== null) update(parsed);
      else if (!typed.trim()) update(0);
    },
    onBlur: () => {
      const raw = moneyDrafts[key];
      if (raw === undefined) return;
      const parsed = parseMoneyBR(raw);
      update(parsed ?? 0);
      setMoneyDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
  });

  function updatePayment(
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) {
    setPayments((prev) =>
      prev.map((item) => (item.method === method ? { ...item, ...patch } : item)),
    );
  }

  function handleTogglePayment(method: ContractPaymentMethod) {
    if (method === "sinal" && lockedSignal) return;
    if (method === "promissoria" && lockedPromissory) return;
    setPayments((prev) => {
      const exists = prev.some((item) => item.method === method);
      if (exists) {
        return prev.filter((item) => item.method !== method);
      }
      const used = sumContractPayments(applyMoneyDraftsToPayments(prev, moneyDrafts));
      const remaining = Math.max(0, Math.round((totalNumber - used) * 100) / 100);
      const nextItem: ContractPaymentItem =
        method === "promissoria"
          ? { method, amount: 0, noteIds: [], notes: [] }
          : { method, amount: remaining };
      return method === "sinal" ? [nextItem, ...prev] : [...prev, nextItem];
    });
  }

  function handleUseRemaining(method: ContractPaymentMethod, amount: number) {
    const key = method === "sinal" ? "signal" : method;
    setMoneyDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      delete next[`${method}:amount`];
      return next;
    });
    updatePayment(method, { amount });
  }

  function handleTotalChange(raw: string) {
    const typed = moneyTyping(raw);
    setTotalText(typed);
    const parsed = parseMoneyBR(typed);
    if (parsed !== null && payments.length === 1 && payments[0].method === "pix") {
      setPayments([{ method: "pix", amount: parsed }]);
      setMoneyDrafts((prev) => {
        const next = { ...prev };
        delete next.pix;
        delete next["pix:amount"];
        return next;
      });
    }
  }

  function handleSelectExistingCustomer(id: string, item: CustomerOption | null) {
    if (!id || !item) {
      setCustomerId("novo");
      setCustomerLabel("");
      return;
    }
    setIsNewCustomer(false);
    setCustomerId(id);
    setCustomerLabel(item.label);
    setCustomerName(item.name);
    setCustomerPhone(formatPhoneBR(item.phone));
    setCpf(item.cpf ? formatCpfOrCnpjBR(item.cpf) : "");
    setRg(item.rg ?? "");
    setAddress(item.address ?? "");
  }

  function handleSubmit() {
    setError("");
    const finalPayments = applyMoneyDraftsToPayments(payments, moneyDrafts);
    const earlyPayload = buildEarlyReleasePayload(
      earlyReleaseDraft,
      totalNumber,
      finalPayments,
    );

    const payloadObj = {
      vehicle: {
        brand,
        model,
        version,
        year,
        yearModel,
        color,
        plate,
        renavam,
        chassis,
        km,
        fuel,
        transmission,
        conditionNotes,
      },
      buyerProfile,
      customerId: isNewCustomer ? "novo" : customerId,
      customerName,
      customerPhone,
      cpf,
      rg,
      address,
      total: totalNumber,
      payments: finalPayments,
      saleDate,
      conditions,
      earlyRelease: earlyPayload,
      expectedUpdatedAt: initial?.updatedAt ?? "",
    };

    const raw = JSON.stringify(payloadObj);
    const clientCheck = parseRepasseFlowInput(raw);
    if (!clientCheck.ok) {
      setError(clientCheck.message);
      toast.error(clientCheck.message);
      return;
    }

    startTransition(async () => {
      const response =
        mode === "create"
          ? await createRepasse(raw)
          : mode === "reissue" && initial
            ? await reissueRepasseContract(initial.id, raw)
            : initial
              ? await updateRepasse(initial.id, raw)
              : { ok: false, message: "Repasse inválido." };

      if (!response.ok) {
        setError(response.message);
        toast.error(response.message);
        return;
      }

      toast.success(response.message);
      onSuccess(response);
    });
  }

  const heading =
    mode === "create"
      ? "Novo repasse"
      : mode === "reissue"
        ? "Reemitir contrato de repasse (nova versão)"
        : "Editar repasse e gerar nova versão do contrato";

  const submitLabel =
    mode === "create"
      ? "Registrar repasse e gerar contrato"
      : mode === "reissue"
        ? "Reemitir contrato (nova versão)"
        : "Salvar edição e gerar nova versão do contrato";

  return (
    <Card
      title={heading}
      action={
        onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className={btn.ghost}
            disabled={pending}
          >
            Fechar
          </button>
        ) : undefined
      }
      className="border-brand/40"
    >
      <div className="space-y-6" data-testid="repasse-form">
        <p className="border-l-2 border-brand bg-asphalt/50 px-3 py-2 text-xs text-cream/85">
          Veículos cadastrados aqui ficam em regime de <strong>repasse</strong>: nunca
          aparecem no site público, catálogo Meta, sitemap, chat ou placar de vendas. O
          contrato gerado é próprio de repasse, sem garantia (garantia zero).
        </p>

        {error ? (
          <div
            role="alert"
            className="border border-brand/60 bg-brand/10 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </div>
        ) : null}

        {/* 1. Dados do veículo de repasse */}
        <fieldset className="space-y-4 border border-white/15 bg-asphalt/30 p-4">
          <legend className="px-1 font-display text-xs font-semibold uppercase tracking-wider text-cream">
            1. Veículo do repasse
          </legend>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1 text-xs font-medium text-muted">
              Marca *
              <input
                name="repasseBrand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Ex.: Volkswagen"
                maxLength={60}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Modelo *
              <input
                name="repasseModel"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Ex.: Gol"
                maxLength={80}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Versão
              <input
                name="repasseVersion"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="Ex.: 1.6 MSI Trendline"
                maxLength={80}
                className={inputClass}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <label className="block space-y-1 text-xs font-medium text-muted">
              Ano fab. *
              <input
                name="repasseYear"
                inputMode="numeric"
                value={year}
                onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="2018"
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Ano modelo *
              <input
                name="repasseYearModel"
                inputMode="numeric"
                value={yearModel}
                onChange={(e) =>
                  setYearModel(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                placeholder="2019"
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Cor
              <input
                name="repasseColor"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Ex.: Prata"
                maxLength={40}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Quilometragem (km) *
              <input
                name="repasseKm"
                inputMode="numeric"
                value={km}
                onChange={(e) => setKm(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="Ex.: 118500"
                className={inputClass}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-5">
            <label className="block space-y-1 text-xs font-medium text-muted">
              Placa *
              <input
                name="repassePlate"
                value={plate}
                onChange={(e) => setPlate(formatPlateInput(e.target.value))}
                placeholder="ABC1D23"
                maxLength={8}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              RENAVAM
              <input
                name="repasseRenavam"
                inputMode="numeric"
                value={renavam}
                onChange={(e) =>
                  setRenavam(e.target.value.replace(/\D/g, "").slice(0, 11))
                }
                placeholder="11 dígitos"
                maxLength={11}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted sm:col-span-1">
              Chassi
              <input
                name="repasseChassis"
                value={chassis}
                onChange={(e) =>
                  setChassis(
                    e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 17),
                  )
                }
                placeholder="17 caracteres"
                maxLength={17}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Combustível
              <select
                name="repasseFuel"
                value={fuel}
                onChange={(e) => setFuel(e.target.value)}
                className={inputClass}
              >
                {REPASSE_FUEL_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Câmbio
              <select
                name="repasseTransmission"
                value={transmission}
                onChange={(e) => setTransmission(e.target.value)}
                className={inputClass}
              >
                {REPASSE_TRANSMISSION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-muted">
            Observações do estado do veículo (sai no contrato)
            <textarea
              name="repasseConditionNotes"
              rows={3}
              value={conditionNotes}
              onChange={(e) => setConditionNotes(e.target.value)}
              maxLength={REPASSE_CONDITION_MAX}
              placeholder="Descreva avarias aparentes, itens de desgaste, detalhes de pintura, mecânica ou pendências conhecidas (ex.: para-choque traseiro ralado, pneus dianteiros meia-vida, ar-condicionado precisando de recarga)."
              className={inputClass}
            />
            <span className="block text-right text-[11px] text-muted">
              {conditionNotes.length}/{REPASSE_CONDITION_MAX} caracteres
            </span>
          </label>
        </fieldset>

        {/* 2. Comprador e perfil contratual */}
        <fieldset className="space-y-4 border border-white/15 bg-asphalt/30 p-4">
          <legend className="px-1 font-display text-xs font-semibold uppercase tracking-wider text-cream">
            2. Comprador e regime contratual
          </legend>

          <div className="space-y-2">
            <p
              id="repasse-buyer-profile-label"
              className="text-xs font-medium text-muted"
            >
              Perfil do comprador (define a cláusula jurídica do contrato):
            </p>
            <div
              role="radiogroup"
              aria-labelledby="repasse-buyer-profile-label"
              className="grid gap-2.5 sm:grid-cols-2"
            >
              {REPASSE_BUYER_PROFILES.map((profile) => {
                const selected = buyerProfile === profile.id;
                return (
                  <label
                    key={profile.id}
                    className={`block cursor-pointer border p-3 text-left transition focus-within:outline-none focus-within:ring-2 focus-within:ring-brand/80 ${
                      selected
                        ? "border-brand bg-brand/15 text-cream"
                        : "border-white/15 bg-ink/50 text-cream/80 hover:border-white/35"
                    }`}
                  >
                    <input
                      type="radio"
                      name="repasseBuyerProfile"
                      value={profile.id}
                      checked={selected}
                      onChange={() => setBuyerProfile(profile.id)}
                      className="sr-only"
                    />
                    <span className="block font-display text-sm font-semibold">
                      {profile.label}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-cream/75">
                      {profile.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-cream">
              <input
                type="checkbox"
                checked={isNewCustomer}
                disabled={hasLinkedPromissories}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsNewCustomer(checked);
                  if (checked) {
                    setCustomerId("novo");
                    setCustomerLabel("");
                  }
                }}
                className="h-4 w-4 accent-brand"
              />
              Cadastrar cliente novo neste repasse
            </label>
            {hasLinkedPromissories ? (
              <span className="text-xs text-muted">
                Comprador travado porque há promissórias vinculadas.
              </span>
            ) : null}
          </div>

          {!isNewCustomer ? (
            <div className="space-y-1 text-sm">
              <label className="block text-xs font-medium text-muted">
                Buscar cliente cadastrado
              </label>
              <SearchSelect<CustomerOption>
                name="repasseCustomerId"
                value={customerId === "novo" ? "" : customerId}
                selectedLabel={customerLabel}
                disabled={hasLinkedPromissories}
                placeholder="Digite nome, telefone ou CPF/CNPJ"
                onChange={handleSelectExistingCustomer}
                loadOptions={async (query, signal) => {
                  const res = await fetch(
                    `/api/admin/clientes?q=${encodeURIComponent(query)}&take=20`,
                    { signal },
                  );
                  if (!res.ok) throw new Error("Falha ao buscar clientes.");
                  const data = (await res.json()) as {
                    customers: Array<{
                      id: string;
                      name: string;
                      phone: string;
                      cpf?: string | null;
                      rg?: string | null;
                      address?: string | null;
                    }>;
                  };
                  return data.customers.map((c) => ({
                    ...c,
                    label: `${c.name} · ${c.phone}`,
                  }));
                }}
              />
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium text-muted">
              {buyerProfile === "lojista" ? "Nome / Razão social *" : "Nome do comprador *"}
              <input
                name="repasseCustomerName"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={
                  buyerProfile === "lojista"
                    ? "Ex.: Multimarcas Exemplo Ltda"
                    : "Ex.: João Carlos da Silva"
                }
                maxLength={120}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Telefone (com DDD) *
              <input
                name="repasseCustomerPhone"
                inputMode="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(formatPhoneBR(e.target.value))}
                placeholder="(27) 99999-0000"
                className={inputClass}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1 text-xs font-medium text-muted">
              {buyerProfile === "lojista" ? "CNPJ *" : "CPF *"}
              <input
                name="repasseCustomerCpf"
                inputMode="numeric"
                required
                value={cpf}
                onChange={(e) => setCpf(formatCpfOrCnpjBR(e.target.value))}
                placeholder={
                  buyerProfile === "lojista"
                    ? "00.000.000/0001-00"
                    : "000.000.000-00"
                }
                className={inputClass}
              />
              <span className="block text-[11px] font-normal text-muted">
                {buyerProfile === "lojista"
                  ? "Obrigatório CNPJ válido (14 dígitos) para perfil lojista."
                  : "Obrigatório CPF válido (11 dígitos) no contrato de repasse."}
              </span>
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              {buyerProfile === "lojista" ? "RG / Inscrição Estadual" : "RG"}
              <input
                name="repasseCustomerRg"
                value={rg}
                onChange={(e) => setRg(e.target.value)}
                placeholder="Opcional"
                maxLength={24}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Endereço completo
              <input
                name="repasseCustomerAddress"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Rua, número, bairro, cidade/UF"
                maxLength={240}
                className={inputClass}
              />
            </label>
          </div>
        </fieldset>

        {/* 3. Preço, data e pagamento dividido */}
        <fieldset className="space-y-4 border border-white/15 bg-asphalt/30 p-4">
          <legend className="px-1 font-display text-xs font-semibold uppercase tracking-wider text-cream">
            3. Valor, data e pagamento
          </legend>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium text-muted">
              Preço de venda (R$) *
              <input
                name="repasseTotal"
                inputMode="decimal"
                value={totalText}
                onChange={(e) => handleTotalChange(e.target.value)}
                placeholder="Ex.: 28.500,00"
                className={inputClass}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted">
              Data da venda *
              <input
                name="repasseSaleDate"
                type="date"
                max={todayIso}
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className={inputClass}
              />
              <span className="block text-[11px] text-muted">
                Padrão: hoje (horário de Brasília). Não permite data futura.
              </span>
            </label>
          </div>

          <SalePaymentEditor
            payments={payments}
            selectedPayments={effectivePayments}
            signal={hasSignal}
            paymentTotal={paymentTotal}
            totalNumber={totalNumber}
            hasReservedSignal={false}
            lockedSignal={lockedSignal}
            lockedPromissory={lockedPromissory}
            moneyField={moneyField}
            onToggle={handleTogglePayment}
            updatePayment={updatePayment}
            onUseRemaining={handleUseRemaining}
            renderPromissorySlot={
              mode === "create"
                ? (payment) => (
                    <SalePromissoryPayment
                      payment={payment}
                      customer={
                        customerName.trim()
                          ? {
                              id: isNewCustomer ? "novo" : customerId,
                              label: customerLabel || `${customerName} · ${customerPhone}`,
                              name: customerName,
                              phone: customerPhone,
                              cpf,
                              rg,
                              address,
                            }
                          : null
                      }
                      remaining={Math.max(
                        0,
                        Math.round(
                          (totalNumber - (paymentTotal - payment.amount)) * 100,
                        ) / 100,
                      )}
                      onChange={(patch) => updatePayment("promissoria", patch)}
                      onBusyChange={setPromissoryBusy}
                    />
                  )
                : undefined
            }
          />
        </fieldset>

        {/* 4. Liberação antecipada e observações */}
        <fieldset className="space-y-4 border border-white/15 bg-asphalt/30 p-4">
          <legend className="px-1 font-display text-xs font-semibold uppercase tracking-wider text-cream">
            4. Condições adicionais e liberação antecipada
          </legend>

          <SaleEarlyReleaseSection
            draft={earlyReleaseDraft}
            totalNumber={totalNumber}
            selectedPayments={effectivePayments}
            defaultReleaseDate={saleDate || todayIso}
            onChange={setEarlyReleaseDraft}
            onUpdateCreditLetterTotal={(totalLetterAmount) =>
              updatePayment("carta_credito", { totalLetterAmount })
            }
          />

          <label className="block space-y-1 text-xs font-medium text-muted">
            Observações da negociação (sai na cláusula de condições adicionais)
            <textarea
              name="repasseConditions"
              rows={3}
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              maxLength={MAX_PUBLIC_SALE_NOTES_LENGTH}
              placeholder="Opcional: combinações específicas de entrega, documentos, quitação ou prazos."
              className={inputClass}
            />
            <span className="block text-right text-[11px] text-muted">
              {conditions.length}/{MAX_PUBLIC_SALE_NOTES_LENGTH} caracteres
            </span>
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/15 pt-4">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className={btn.outline}
              disabled={pending}
            >
              Cancelar
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={pending || promissoryBusy}
            className={btn.primary}
          >
            {pending ? "Salvando..." : submitLabel}
          </button>
        </div>
      </div>
    </Card>
  );
}
