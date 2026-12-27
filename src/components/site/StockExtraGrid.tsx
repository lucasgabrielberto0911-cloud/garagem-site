"use client";

import { memo } from "react";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import type { VehicleCardRecord } from "@/lib/stock-query";

const MemoVehicleGrid = memo(VehicleGrid);

/** Grid client carregado sob demanda apenas a partir da 2ª página do `/estoque`. */
export function StockExtraGrid({
  vehicles,
  returnTo,
  destaqueLimit,
}: {
  vehicles: VehicleCardRecord[];
  returnTo: string;
  destaqueLimit: number;
}) {
  return (
    <div className="mt-[0.875rem]">
      <MemoVehicleGrid
        vehicles={vehicles}
        returnTo={returnTo}
        priorityCount={0}
        destaqueLimit={destaqueLimit}
        photoLayout="stock"
      />
    </div>
  );
}
