"use client";

import { useState } from "react";
import { ADMIN_VEHICLE_FORM_FIPE_ENABLED } from "@/lib/admin-vehicle-form-fipe";
import type { FipeQuote } from "@/lib/fipe";

type Identity = { category: string; brand: string; model: string; version: string; yearModel: string; fuel: string };

export function useVehicleFipe(
  identity: Identity,
  enabled: boolean = ADMIN_VEHICLE_FORM_FIPE_ENABLED,
) {
  const [selection, setSelection] = useState<{ identity: Identity; quote: FipeQuote } | null>(null);
  return {
    quote:
      enabled &&
      selection &&
      Object.entries(identity).every(([key, value]) => selection.identity[key as keyof Identity] === value)
        ? selection.quote
        : null,
    remember(quote: FipeQuote) {
      if (!enabled) return;
      const { brand, model, version, yearModel, fuel } = quote.vehicle;
      setSelection({ identity: { category: identity.category, brand, model, version, yearModel: String(yearModel), fuel }, quote });
    },
  };
}
