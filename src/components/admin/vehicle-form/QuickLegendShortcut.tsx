"use client";

import { useRef, useState } from "react";
import { btn, inputClass } from "@/components/admin/ui";
import {
  parseLegend,
  sanitizeLegendText,
  type LegendData,
  type LegendField,
} from "@/lib/legend-parser";
import { findQuickLegendConflicts } from "@/lib/quick-legend";
import type { VehicleFormModel } from "./useVehicleFormState";

/**
 * Atalho "Colar legenda" no começo da etapa Dados do veículo (cadastro e edição).
 * Preenche os campos no mesmo lugar, sem trocar de etapa às escondidas, e
 * preserva qualquer valor já digitado (mostrando "Usar valor da legenda" em divergência).
 */
export function QuickLegendShortcut({
  form,
}: {
  form: Pick<
    VehicleFormModel,
    | "values"
    | "year"
    | "yearModel"
    | "color"
    | "transmission"
    | "fuel"
    | "engine"
    | "description"
    | "accessories"
    | "setDescription"
    | "setAccessories"
    | "setDirty"
    | "applyLegend"
    | "changeLegendField"
    | "setLegendRevision"
  >;
}) {
  const [open, setOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [detected, setDetected] = useState<LegendData>({});
  const [detectedDescription, setDetectedDescription] = useState("");
  const [detectedAccessories, setDetectedAccessories] = useState<string[]>([]);
  const [sensitive, setSensitive] = useState<string[]>([]);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const currentData: Record<LegendField, string> = {
    price: form.values.price,
    km: form.values.km,
    year: form.year,
    yearModel: form.yearModel,
    color: form.color,
    transmission: form.transmission,
    fuel: form.fuel,
    engine: form.engine,
  };

  function handlePasteChange(raw: string) {
    const sanitized = sanitizeLegendText(raw);
    setRawText(sanitized.clean);
    setSensitive(sanitized.found);
    const parsed = parseLegend(sanitized.clean);
    setDetected(parsed.data);
    setDetectedDescription(parsed.description);
    setDetectedAccessories(parsed.accessories);
    form.applyLegend(
      { ...parsed, sensitive: sanitized.found },
      { preserveExistingText: true },
    );
    form.setLegendRevision((rev) => rev + 1);
    const foundFields = Object.values(parsed.data).filter(Boolean).length;
    const foundTotal =
      foundFields +
      parsed.accessories.length +
      (parsed.description.trim() ? 1 : 0);
    setAppliedCount(sanitized.clean.trim() ? foundTotal : null);
  }

  const conflicts = findQuickLegendConflicts({
    detectedData: detected,
    detectedDescription,
    detectedAccessories,
    currentData,
    currentDescription: form.description,
    currentAccessories: form.accessories,
  });

  return (
    <div
      data-testid="quick-legend-shortcut"
      className="border border-white/10 bg-ink/50 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-sm font-semibold uppercase tracking-wider text-cream">
            Já tem a legenda pronta?
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Cole a legenda aqui para preencher ano, km, cor, combustível, câmbio,
            preço e opcionais sem sair desta etapa. Campos já preenchidos não são
            sobrescritos sem confirmação.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="quick-legend-panel"
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next) {
              requestAnimationFrame(() => textareaRef.current?.focus());
            }
          }}
          className={`${btn.primary} w-full shrink-0 sm:w-auto`}
        >
          {open ? "Fechar atalho" : "Colar legenda"}
        </button>
      </div>

      {open ? (
        <div
          id="quick-legend-panel"
          className="mt-4 space-y-3 border-t border-white/10 pt-4"
        >
          <label
            htmlFor="quick-legend-paste"
            className="block text-sm font-semibold text-cream"
          >
            Cole a legenda do anúncio
          </label>
          <p className="text-sm text-muted">
            Campos já preenchidos são mantidos e divergências aparecem abaixo para
            você escolher. Para editar a descrição final, remover opcionais ou
            revisar com IA, use a etapa Preço e anúncio.
          </p>
          {sensitive.length > 0 ? (
            <p role="alert" className="text-sm text-cream">
              Tiramos da legenda ({sensitive.join(", ")}). Esses dados não
              aparecem no anúncio nem vão para a IA.
            </p>
          ) : null}
          <textarea
            ref={textareaRef}
            id="quick-legend-paste"
            rows={6}
            value={rawText}
            onChange={(event) => handlePasteChange(event.target.value)}
            placeholder="Cole aqui a legenda completa do anúncio."
            className={`${inputClass} resize-y`}
          />
          {appliedCount !== null ? (
            <p role="status" className="text-sm text-cream">
              Legenda lida nesta etapa: confira marca, modelo e os dados preenchidos
              abaixo.
            </p>
          ) : null}
          {conflicts.length > 0 ? (
            <div className="space-y-2 border border-brand-orange/40 bg-brand-orange/10 p-3 text-sm">
              {conflicts.map((conflict) => {
                if (conflict.kind === "field") {
                  return (
                    <p key={conflict.field} role="status" className="text-cream">
                      Divergência em {conflict.label}: legenda informa{" "}
                      {conflict.incoming}. Campo mantido: {conflict.current}.{" "}
                      <button
                        type="button"
                        className="min-h-11 font-semibold underline underline-offset-4"
                        onClick={() => {
                          form.changeLegendField(
                            conflict.field,
                            conflict.incoming,
                          );
                          form.setLegendRevision((rev) => rev + 1);
                        }}
                      >
                        Usar valor da legenda
                      </button>
                    </p>
                  );
                }
                if (conflict.kind === "description") {
                  return (
                    <p key="description" role="status" className="text-cream">
                      Divergência em Descrição: a legenda traz outro texto.
                      Descrição atual mantida.{" "}
                      <button
                        type="button"
                        className="min-h-11 font-semibold underline underline-offset-4"
                        onClick={() => {
                          form.setDescription(conflict.incoming);
                          form.setDirty(true);
                          form.setLegendRevision((rev) => rev + 1);
                        }}
                      >
                        Usar valor da legenda
                      </button>
                    </p>
                  );
                }
                return (
                  <p key="accessories" role="status" className="text-cream">
                    Divergência em Opcionais: a legenda informa{" "}
                    {conflict.incoming.length}{" "}
                    {conflict.incoming.length === 1 ? "item" : "itens"}.
                    Opcionais atuais mantidos.{" "}
                    <button
                      type="button"
                      className="min-h-11 font-semibold underline underline-offset-4"
                      onClick={() => {
                        form.setAccessories(conflict.incoming);
                        form.setLegendRevision((rev) => rev + 1);
                      }}
                    >
                      Usar valor da legenda
                    </button>
                  </p>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
