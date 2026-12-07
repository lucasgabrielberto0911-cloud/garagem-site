"use client";

import type { ReactNode } from "react";
import type { VehicleWizardStep } from "@/lib/admin-form-sections";
import { VehicleFormFooter } from "./VehicleFormFooter";

export const WIZARD_STEP_LABELS = [
  "Dados do veículo",
  "Fotos e vídeo",
  "Preço e anúncio",
  "Revisar e publicar",
] as const;

export const WIZARD_STEP_SHORT_LABELS = [
  "Dados",
  "Fotos",
  "Preço e anúncio",
  "Revisar",
] as const;

export function VehicleWizardNav({
  step,
  errorSteps,
  disabled,
  onStepSelect,
  onBack,
  onNext,
  children,
}: {
  step: VehicleWizardStep;
  errorSteps: VehicleWizardStep[];
  disabled: boolean;
  onStepSelect?: (target: VehicleWizardStep) => void;
  onBack: () => void;
  onNext: () => void;
  children?: ReactNode;
}) {
  return (
    <VehicleFormFooter>
      <div className="mx-auto max-w-4xl space-y-2.5">
        <ol className="grid grid-cols-4 gap-1.5 font-display text-sm sm:gap-2">
          {WIZARD_STEP_LABELS.map((label, index) => {
            const current = (index + 1) as VehicleWizardStep;
            const hasError = errorSteps.includes(current);
            const isActive = step === current;
            const isReached = step >= current;
            const indicator = (
              <>
                <div
                  aria-hidden="true"
                  className={`mb-1.5 h-1 w-full transition-colors ${
                    hasError
                      ? "bg-red-400"
                      : isReached
                        ? "bg-brand-gradient"
                        : "bg-white/15 hover:bg-white/30"
                  }`}
                />
                <span className="break-words leading-tight">
                  {current}.{" "}
                  <span className="sm:hidden">
                    {WIZARD_STEP_SHORT_LABELS[index]}
                  </span>
                  <span className="hidden sm:inline">{label}</span>
                  {hasError ? " (erro)" : ""}
                </span>
              </>
            );
            return (
              <li
                key={label}
                aria-current={isActive ? "step" : undefined}
                className="min-w-0"
              >
                {onStepSelect ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onStepSelect(current)}
                    className={`flex min-h-[44px] w-full flex-col justify-start text-left transition touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 ${
                      hasError
                        ? "text-red-400"
                        : isActive
                          ? "font-semibold text-cream"
                          : isReached
                            ? "text-cream/90 hover:text-cream"
                            : "text-muted hover:text-cream"
                    }`}
                  >
                    {indicator}
                  </button>
                ) : (
                  <div
                    className={
                      hasError
                        ? "text-red-400"
                        : isReached
                          ? "text-cream"
                          : "text-muted"
                    }
                  >
                    {indicator}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <div className="flex items-center justify-between gap-3 font-display">
          <button
            type="button"
            disabled={disabled || step === 1}
            onClick={onBack}
            className="min-h-11 border border-white/20 px-5 py-2 text-sm disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Voltar
          </button>
          {step === 4 ? (
            <div className="flex min-h-11 items-center">{children}</div>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={onNext}
              className="min-h-11 bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Próximo
            </button>
          )}
        </div>
      </div>
    </VehicleFormFooter>
  );
}
