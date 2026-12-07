import { useEffect, useRef, useState } from "react";
import {
  SECTIONS_BY_STEP,
  type VehicleWizardStep,
} from "@/lib/admin-form-sections";
import { stepForField } from "@/lib/admin-vehicle-form-validate";
import { VehicleWizardNav } from "@/components/admin/VehicleWizardNav";
import { IdentitySection } from "./sections/IdentitySection";
import { PriceStatusSection } from "./sections/PriceStatusSection";
import { PhotosSection } from "./sections/PhotosSection";
import { SpecsSection } from "./sections/SpecsSection";
import { LegendSection } from "./sections/LegendSection";
import { OperationSection } from "./sections/OperationSection";
import { QuickLegendShortcut } from "./QuickLegendShortcut";
import { SubmitButton } from "./SubmitButton";
import type { VehicleFormProps } from "./types";
import type { VehicleFormModel } from "./useVehicleFormState";

export type WizardLayoutProps = {
  form: VehicleFormModel;
  vehicle?: VehicleFormProps["vehicle"];
  mode: VehicleFormProps["mode"];
  adminId: string;
};

/** Preço de compra, documento em nome da loja, chave reserva e manual (só no cadastro). */
function InternalUseDetails({ form }: { form: VehicleFormModel }) {
  const { errors, consigned, purchase } = form;
  const hasError = Boolean(errors.purchasePrice);
  const [open, setOpen] = useState(hasError);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!hasError) return;
    setOpen(true);
    ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [hasError]);

  return (
    <details
      ref={ref}
      id="vehicle-internal-ops"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="border border-white/10 bg-ink/50"
    >
      <summary className="flex min-h-11 cursor-pointer touch-manipulation flex-wrap items-center gap-x-2 px-4 py-2 font-display text-sm font-semibold uppercase tracking-wider text-cream sm:px-5">
        Uso interno (opcional)
        <span
          className={`font-body text-sm font-normal normal-case tracking-normal ${
            hasError ? "text-red-400" : "text-muted"
          }`}
        >
          {consigned
            ? "Consignado · documentos e chaves"
            : purchase
              ? `Compra R$ ${purchase}`
              : "Preço de compra, documento, chave reserva, manual"}
        </span>
      </summary>
      <div className="border-t border-white/10 p-4 sm:p-5">
        <OperationSection form={form} />
      </div>
    </details>
  );
}

export function CreateWizard({
  form,
  vehicle,
  mode,
  adminId,
}: WizardLayoutProps) {
  const {
    step,
    description,
    errors,
    saving,
    draftSaving,
    photosUploading,
    changeStep,
    validate,
  } = form;
  const visible = SECTIONS_BY_STEP[step];

  function handleStepSelect(target: VehicleWizardStep) {
    if (target === step) return;
    if (target < step) {
      changeStep(target);
      return;
    }
    for (let current = step; current < target; current = (current + 1) as VehicleWizardStep) {
      if (!validate(current)) return;
    }
    changeStep(target);
  }

  return (
    <>
      {step === 1 ? <QuickLegendShortcut form={form} /> : null}
      <div hidden={!visible.includes("identificacao")}>
        <IdentitySection form={form} />
      </div>
      <div hidden={!visible.includes("ficha")}>
        <SpecsSection form={form} vehicle={vehicle} collapseAdvanced />
      </div>
      <div hidden={!visible.includes("fotos")}>
        <PhotosSection form={form} vehicle={vehicle} adminId={adminId} />
      </div>
      <div hidden={!visible.includes("essencial")}>
        <PriceStatusSection form={form} vehicle={vehicle} />
      </div>
      <input type="hidden" name="description" value={description} />
      <div hidden={!visible.includes("itens")}>
        <LegendSection form={form} />
      </div>
      <div hidden={!visible.includes("operacao")}>
        <InternalUseDetails form={form} />
      </div>
      <VehicleWizardNav
        step={step}
        errorSteps={([1, 2, 3, 4] as const).filter((candidate) =>
          Object.keys(errors).some(
            (field) => stepForField(field, "create") === candidate,
          ),
        )}
        disabled={saving || draftSaving}
        onStepSelect={handleStepSelect}
        onBack={() => changeStep((step - 1) as VehicleWizardStep)}
        onNext={() => {
          if (validate(step)) changeStep((step + 1) as VehicleWizardStep);
        }}
      >
        <SubmitButton
          pending={saving}
          label={mode === "create" ? "Cadastrar veículo" : "Salvar alterações"}
          disabled={photosUploading || draftSaving}
        />
      </VehicleWizardNav>
    </>
  );
}
