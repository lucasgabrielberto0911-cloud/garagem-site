import { WIZARD_STEP_LABELS } from "@/components/admin/VehicleWizardNav";
import {
  identitySummary,
  fichaSummary,
  descriptionSummary,
  accessoriesSummary,
} from "@/lib/admin-form-sections";
import { parseVehicleKm } from "@/lib/admin-vehicle-fields";
import { catalogStatusFor } from "@/lib/catalog-feed-status";
import { vehicleLocationLabel } from "@/lib/vehicle-location";
import { CONSIGNED_LABEL } from "@/lib/vehicle-ops";
import type { VehicleFormModel } from "./useVehicleFormState";
import type { VehicleFormProps } from "./types";

export function ReviewStep({
  form,
  vehicle,
}: {
  mode: VehicleFormProps["mode"];
  form: VehicleFormModel;
  vehicle?: VehicleFormProps["vehicle"];
}) {
  const {
    step,
    errors,
    photos,
    brand,
    model,
    version,
    color,
    plate,
    year,
    yearModel,
    values,
    transmission,
    fuel,
    engine,
    category,
    locationCity,
    consigned,
    listedPrice,
    status,
    description,
    accessories,
    statusLabel,
  } = form;

  const cityLabel = vehicleLocationLabel(locationCity);
  const catalog =
    step === 4
      ? catalogStatusFor({
          id: vehicle?.id || "novo-veiculo",
          category,
          brand: brand.trim() || "Veículo",
          model: model.trim() || "Anúncio",
          version: version.trim() || null,
          yearModel: Number(yearModel) || new Date().getFullYear(),
          km: parseVehicleKm(values.km) || 0,
          price: listedPrice,
          fuel: fuel || "Flex",
          transmission: transmission || "Manual",
          color: color.trim() || null,
          description: description.trim() || null,
          engine: engine.trim() || null,
          locationCity: locationCity || null,
          status,
          historical: vehicle?.historical ?? false,
          consigned,
          photos: photos.map((photo) => ({ id: photo.id, url: photo.url })),
        })
      : null;

  return (
    <div className="space-y-3">
      <h2
        id="wizard-title"
        tabIndex={-1}
        className="font-display text-lg font-semibold text-cream"
      >
        Etapa {step} de 4: {WIZARD_STEP_LABELS[step - 1]}
      </h2>
      {errors.photos && step === 2 ? (
        <p role="alert" className="text-sm text-red-400">
          {errors.photos}
        </p>
      ) : null}
      {step === 2 ? (
        <p className="text-sm text-muted">
          A primeira foto é a capa. Confira e borre placas visíveis antes de
          publicar.
        </p>
      ) : null}
      <div hidden={step !== 4} className="space-y-3 text-sm text-muted">
        <p>{photos.length} foto(s) · 1ª é a capa</p>
        <p>{identitySummary({ brand, model, version, color, plate })}</p>
        <p>
          {fichaSummary({ year, yearModel, km: values.km, transmission, fuel })}
        </p>
        <p>{descriptionSummary(description)}</p>
        <p>{accessoriesSummary(accessories)}</p>
        <p>
          {values.price ? `R$ ${values.price}` : "Sem preço"} · {statusLabel}
          {cityLabel ? ` · ${cityLabel}` : ""}
          {consigned ? ` · ${CONSIGNED_LABEL}` : ""}
        </p>
        {catalog ? (
          <div
            data-testid="review-catalog-status"
            className={`border px-3 py-2.5 text-sm leading-relaxed ${
              catalog.inCatalog
                ? "border-white/15 bg-ink/60 text-cream"
                : "border-white/10 bg-ink/40 text-muted"
            }`}
          >
            <p className="font-medium text-cream">
              Catálogo da Meta:{" "}
              {catalog.inCatalog ? "Entra no catálogo" : "Não entra no catálogo"}
            </p>
            <p className="mt-0.5 text-sm text-muted">
              {catalog.inCatalog
                ? "O feed automático da Meta atualiza sozinho depois de salvar."
                : catalog.reasons.join(" · ")}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
