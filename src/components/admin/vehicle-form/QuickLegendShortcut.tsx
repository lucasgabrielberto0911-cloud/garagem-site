"use client";

import { useRef, useState } from "react";
import { btn, inputClass } from "@/components/admin/ui";
import { parseMoneyBR } from "@/lib/admin-money";
import { parseVehicleKm } from "@/lib/admin-vehicle-fields";
import {
  LEGEND_FIELDS,
  fold,
  parseLegend,
  sanitizeLegendText,
  type LegendData,
  type LegendField,
} from "@/lib/legend-parser";
import type { VehicleFormModel } from "./useVehicleFormState";

function sameValue(field: LegendField, a: string, b: string) {
  if (field === "price") return parseMoneyBR(a) === parseMoneyBR(b);
  if (field === "km") return parseVehicleKm(a) === parseVehicleKm(b);
  return fold(a.trim()) === fold(b.trim());
}

/**
 * Atalho "Colar legenda" no começo da etapa Dados do veículo.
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
    | "applyLegend"
    | "changeLegendField"
    | "setLegendRevision"
  >;
}) {
  const [open, setOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [detected, setDetected] = useState<LegendData>({});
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
    form.applyLegend({ ...parsed, sensitive: sanitized.found });
    form.setLegendRevision((rev) => rev + 1);
    const foundFields = Object.values(parsed.data).filter(Boolean).length;
    setAppliedCount(
      sanitized.clean.trim() ? foundFields + parsed.accessories.length : null,
    );
  }

  const conflicts = (Object.entries(LEGEND_FIELDS) as Array<[LegendField, string]>)
    .map(([field, label]) => {
      const incoming = detected[field];
      const current = currentData[field];
      if (!incoming || !current || sameValue(field, incoming, current)) return null;
      return { field, label, incoming, current };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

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
            preço e opcionais sem sair desta etapa.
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
            Campos já preenchidos são mantidos. Descrição e opcionais ficam salvos
            na etapa Preço e anúncio.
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
              {conflicts.map((conflict) => (
                <p key={conflict.field} role="status" className="text-cream">
                  Divergência em {conflict.label}: legenda informa{" "}
                  {conflict.incoming}. Campo mantido: {conflict.current}.{" "}
                  <button
                    type="button"
                    className="min-h-11 font-semibold underline underline-offset-4"
                    onClick={() => {
                      form.changeLegendField(conflict.field, conflict.incoming);
                      form.setLegendRevision((rev) => rev + 1);
                    }}
                  >
                    Usar valor da legenda
                  </button>
                </p>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
