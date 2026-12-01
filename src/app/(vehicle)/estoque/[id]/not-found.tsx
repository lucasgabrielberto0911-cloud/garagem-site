import { SoldVehicleNotFound } from "@/components/site/SoldVehicleNotFound";
import { enrichFirstPaintVehiclesWithLqip } from "@/lib/photo-lqip";
import { HOME_PRIORITY_COUNT } from "@/lib/stock-query";
import { getSoldFallbackVehicles } from "@/lib/vehicles";

export default async function VehicleNotFound() {
  const vehicles = await enrichFirstPaintVehiclesWithLqip(
    await getSoldFallbackVehicles(),
    HOME_PRIORITY_COUNT,
  );
  return <SoldVehicleNotFound vehicles={vehicles} />;
}
