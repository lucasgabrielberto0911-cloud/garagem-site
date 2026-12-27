"use client";

import Link from "next/link";
import { useWantedDraft } from "./useWantedDraft";
import { useEffect, useRef, useState, useTransition } from "react";
import { notifySuccess } from "@/lib/notify";
import { focusFormFeedback, useFormViewport } from "@/lib/form-feedback";
import { createWantedLead } from "@/app/(site)/estoque/wanted-actions";
import { formatNumberBR, formatPhoneBR } from "@/lib/format";
import { trackLead } from "@/lib/meta-pixel";
import { SiteLeadHit } from "@/lib/funnel-events";
import {
  buildWantedOrderWhatsAppMessage,
  parseWantedLeadForm,
  WANTED_LEAD_SUCCESS,
  type WantedLeadPage,
} from "@/lib/wanted-lead";
import { HoneypotWebsiteField } from "@/components/site/HoneypotWebsiteField";
import { WhatsAppButton } from "@/components/site/ui";

const inputClass =
  "w-full min-h-[48px] border border-white/25 bg-asphalt px-3.5 py-3 text-base text-cream outline-none transition placeholder:text-cream/60 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand";

function digitsToGrouped(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  const amount = Number(digits);
  return Number.isFinite(amount) ? `R$ ${formatNumberBR(amount)}` : "";
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-brand-light" role="alert">
      {message}
    </p>
  );
}

export function MissingModelForm({
  idPrefix,
  sourcePage,
  title = "Não encontrou o modelo?",
  titleAs = "h2",
  description = "Deixe o modelo que você procura. A loja guarda o pedido e avisa você quando aparecer.",
  contextLabel = "",
  pagePath = "",
  interestVehicleId = "",
  initialModel = "",
  initialPriceMax = "",
  rememberDraft = false,
  draftContextKey = "",
}: {
  idPrefix: string;
  sourcePage: WantedLeadPage;
  title?: string;
  titleAs?: "h1" | "h2";
  description?: string;
  contextLabel?: string;
  pagePath?: string;
  interestVehicleId?: string;
  initialModel?: string;
  initialPriceMax?: string;
  rememberDraft?: boolean;
  draftContextKey?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [ready, setReady] = useState(false);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);

  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (isPending || !focusTarget) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(focusTarget)?.focus();
      setFocusTarget(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isPending, focusTarget]);
  const [sent, setSent] = useState(false);
  const [sentOrder, setSentOrder] = useState<{
    model: string;
    priceMax: number | null;
  } | null>(null);
  const receiptRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useFormViewport(formRef);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [phone, setPhone] = useState("");
  const [priceMax, setPriceMax] = useState(() => digitsToGrouped(initialPriceMax));
  const TitleTag = titleAs;
  const draftContext = JSON.stringify([initialModel, initialPriceMax, draftContextKey, interestVehicleId]);
  const draft = useWantedDraft(formRef, rememberDraft && !sent, draftContext, fields => {
    setPhone(formatPhoneBR(fields.phone));
    setPriceMax(digitsToGrouped(fields.priceMax));
  });

  useEffect(() => {
    if (sent) return focusFormFeedback(receiptRef.current);
  }, [sent]);

  const ids = {
    model: `${idPrefix}-modelo`,
    name: `${idPrefix}-nome`,
    phone: `${idPrefix}-telefone`,
    priceMax: `${idPrefix}-preco-ate`,
    consent: `${idPrefix}-autorizo`,
  };

  function focusField(name: string) {
    const id = ids[name as keyof typeof ids];
    if (!id) return;
    setFocusTarget(id);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const data = new FormData(event.currentTarget);
    const parsed = parseWantedLeadForm(data);
    if (!parsed.ok) {
      setErrors(parsed.fieldErrors);
      setFormError(parsed.message);
      focusField(Object.keys(parsed.fieldErrors)[0] ?? "");
      return;
    }
    if (parsed.ignored) {
      if (rememberDraft) draft.clear();
      setErrors({});
      setFormError("");
      setSentOrder(null);
      setSent(true);
      return;
    }

    setErrors({});
    setFormError("");
    startTransition(async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setFormError("Sem conexão no momento. Verifique sua internet e tente novamente.");
        return;
      }
      try {
        const result = await createWantedLead(data);
        if (result.ok) {
          if (rememberDraft) draft.clear();
          // Sem o modelo digitado: texto livre não vai para Meta/GA4.
          trackLead({
            content_ids: [],
            content_name: "Não encontrou o modelo",
          });
          notifySuccess(result.message);
          setSentOrder(
            parsed.lead
              ? { model: parsed.lead.model, priceMax: parsed.lead.priceMax }
              : null,
          );
          setSent(true);
          return;
        }
        const fieldErrors = result.fieldErrors ?? {};
        setErrors(fieldErrors);
        setFormError(result.message);
        focusField(Object.keys(fieldErrors)[0] ?? "");
      } catch {
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        const message = offline
          ? "Sem conexão no momento. Verifique sua internet e tente novamente."
          : "Não foi possível enviar agora. Tente de novo.";
        setFormError(message);
      }
    });
  }

  if (sent) {
    return (
      <section
        data-missing-model-form=""
        ref={receiptRef}
        tabIndex={-1}
        aria-labelledby={`${idPrefix}-recebido`}
        className="scroll-mt-24 border border-brand/40 bg-ink p-6 text-center outline-none sm:p-8"
        aria-live="polite"
      >
        <TitleTag id={`${idPrefix}-recebido`} className="font-display text-xl font-bold text-cream">
          Pedido recebido
        </TitleTag>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-cream/85">
          {WANTED_LEAD_SUCCESS}
        </p>
        <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <SiteLeadHit contentName="Não encontrou o modelo">
            <WhatsAppButton
              message={buildWantedOrderWhatsAppMessage(sentOrder?.model, sentOrder?.priceMax)}
              size="lg"
              trackingLabel="pedido-recebido"
              className="w-full sm:w-auto"
            >
              Falar no WhatsApp agora
            </WhatsAppButton>
          </SiteLeadHit>
          <button
            type="button"
            onClick={() => {
              setPhone("");
              setPriceMax(digitsToGrouped(initialPriceMax));
              setErrors({});
              setFormError("");
              setSentOrder(null);
              setSent(false);
              focusField("phone");
            }}
            className="min-h-[48px] border border-white/20 px-5 py-3 font-display text-xs font-semibold uppercase tracking-wide text-cream transition hover:border-brand hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Enviar outro pedido
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      data-missing-model-form=""
      className="border border-white/20 bg-ink p-4 sm:p-5"
    >
      <TitleTag className="font-display text-xl font-bold tracking-tight text-cream sm:text-2xl">
        {title}
      </TitleTag>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream/75">
        {description}
      </p>

      <form ref={formRef} className="relative mt-4" noValidate onSubmit={handleSubmit}
        onInvalid={(event) => event.preventDefault()}
        onInput={rememberDraft ? draft.remember : undefined}
        onChange={rememberDraft ? draft.remember : undefined}>
        <fieldset disabled={isPending} className="min-w-0">
          <HoneypotWebsiteField id={`${idPrefix}-website`} />

          <input type="hidden" name="sourcePage" value={sourcePage} />
          <input type="hidden" name="contextLabel" value={contextLabel} />
          <input type="hidden" name="pagePath" value={pagePath} />
          {interestVehicleId ? (
            <input type="hidden" name="interestVehicleId" value={interestVehicleId} />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={ids.phone}
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream/85"
              >
                Telefone com DDD
                <span className="ml-1 text-brand-light" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={ids.phone}
                name="phone"
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(formatPhoneBR(event.target.value))}
                placeholder="(00) 00000-0000"
                aria-invalid={Boolean(errors.phone) || undefined}
                aria-describedby={errors.phone ? `${ids.phone}-erro` : undefined}
                className={inputClass}
              />
              <FieldError id={`${ids.phone}-erro`} message={errors.phone} />
            </div>
            <div>
              <label
                htmlFor={ids.name}
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream/85"
              >
                Nome
                <span className="ml-1 text-brand-light" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={ids.name}
                name="name"
                required
                autoComplete="name"
                placeholder="Nome completo"
                aria-invalid={Boolean(errors.name) || undefined}
                aria-describedby={errors.name ? `${ids.name}-erro` : undefined}
                className={inputClass}
              />
              <FieldError id={`${ids.name}-erro`} message={errors.name} />
            </div>

            <div>
              <label
                htmlFor={ids.model}
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream/85"
              >
                Veículo que procura
                <span className="ml-1 text-brand-light" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={ids.model}
                name="model"
                required
                defaultValue={initialModel}
                autoComplete="off"
                placeholder="Ex.: Corolla automático"
                aria-invalid={Boolean(errors.model) || undefined}
                aria-describedby={errors.model ? `${ids.model}-erro` : undefined}
                className={inputClass}
              />
              <FieldError id={`${ids.model}-erro`} message={errors.model} />
            </div>

            <div>
              <label htmlFor={ids.priceMax} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream/85">
                Valor máximo <span className="normal-case font-normal text-cream/75">(opcional)</span>
              </label>
              <input
                id={ids.priceMax}
                name="priceMax"
                inputMode="numeric"
                value={priceMax}
                onChange={(event) => setPriceMax(digitsToGrouped(event.target.value))}
                placeholder="R$ 80.000"
                aria-invalid={Boolean(errors.priceMax) || undefined}
                aria-describedby={errors.priceMax ? `${ids.priceMax}-erro` : undefined}
                className={inputClass}
              />
              <FieldError id={`${ids.priceMax}-erro`} message={errors.priceMax} />
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-cream/75">
            A Garagem usa seu nome e telefone só para atender este pedido de compra.{" "}
            <Link href="/privacidade" prefetch={false} className="text-cream underline decoration-white/30 underline-offset-2 hover:text-brand-light">
              Política de privacidade
            </Link>
          </p>
          <label htmlFor={ids.consent} className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 py-1 text-sm leading-snug text-cream">
            <span className="relative -ml-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center">
              <input
                id={ids.consent}
                name="consent"
                type="checkbox"
                value="sim"
                aria-invalid={Boolean(errors.consent) || undefined}
                aria-describedby={errors.consent ? `${ids.consent}-erro` : undefined}
                className="peer absolute inset-0 h-11 w-11 cursor-pointer opacity-0 touch-manipulation"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none flex h-5 w-5 items-center justify-center rounded-[3px] border border-white/40 bg-asphalt text-white transition peer-checked:border-brand peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-ink [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100"
              >
                <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
                  <path
                    d="M3.5 8.5 6.5 11.5 12.5 4.5"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </span>
            <span>
              Autorizo a Garagem a entrar em contato pelo telefone informado quando chegar um veículo compatível.
            </span>
          </label>
          <FieldError id={`${ids.consent}-erro`} message={errors.consent} />

          {formError ? (
            <p className="mt-4 text-sm text-brand-light" role="alert">
              {formError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={!ready || isPending}
            aria-busy={isPending}
            className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center bg-brand px-7 font-display text-sm font-semibold uppercase tracking-wide text-cream transition hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-70 sm:w-auto"
          >
            {isPending ? "Enviando…" : "Enviar pedido"}
          </button>
        </fieldset>
        {rememberDraft && (draft.saved || draft.restored || draft.failed) ? (
          <div data-wanted-draft="" className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-white/20 bg-asphalt px-3 py-2 text-xs text-cream/80">
            <p role="status">{draft.failed ? "Não foi possível guardar o rascunho nesta aba. Você pode continuar preenchendo e enviar." : draft.restored ? "Seu preenchimento foi recuperado." : "Rascunho guardado nesta aba."}</p>
            <button type="button" disabled={isPending} onClick={() => {
              draft.discard(); setErrors({}); setFormError(""); focusField("phone");
            }} className="min-h-11 shrink-0 px-2 text-cream underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">Apagar preenchimento</button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
