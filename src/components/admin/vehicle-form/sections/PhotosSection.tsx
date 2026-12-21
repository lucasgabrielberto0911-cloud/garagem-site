import { WizardSection } from "../WizardSection";
import type { VehicleFormModel } from "../useVehicleFormState";
import type { VehicleFormProps } from "../types";
import { VehiclePhotoManager } from "@/components/admin/VehiclePhotoManager";

const PHOTO_ANGLE_GUIDE = [
  "1. Capa 3/4 dianteira",
  "2. Laterais",
  "3. Traseira",
  "4. Interior",
  "5. Painel / km",
] as const;

export function PhotosSection({
  form,
  vehicle,
  adminId,
}: {
  form: Pick<
    VehicleFormModel,
    | "photos"
    | "changePhotos"
    | "setPhotosUploading"
    | "draftScope"
    | "brand"
    | "model"
    | "yearModel"
    | "sectionProps"
  >;
  vehicle?: VehicleFormProps["vehicle"];
  adminId: string;
}) {
  const {
    photos,
    changePhotos,
    setPhotosUploading,
    draftScope,
    brand,
    model,
    yearModel,
    sectionProps,
  } = form;
  return (
    <WizardSection
      {...sectionProps("fotos")}
      title={`Fotos e vídeo${photos.length > 0 ? ` (${photos.length})` : ""}`}

      action={
        photos.length > 0 ? (
          <span className="text-sm text-muted">
            1ª = capa · setas ou alça ⠿ para reordenar
          </span>
        ) : null
      }
    >
      <div
        data-testid="photo-angles-guide"
        className="mb-4 border border-white/10 bg-asphalt/60 p-3"
      >
        <p className="font-display text-sm font-semibold uppercase tracking-wider text-cream">
          Roteiro sugerido de fotos (opcional)
        </p>
        <ol className="mt-2 flex flex-wrap gap-1.5 text-sm text-cream/90">
          {PHOTO_ANGLE_GUIDE.map((angle) => (
            <li
              key={angle}
              className="border border-white/10 bg-ink/80 px-2.5 py-1"
            >
              {angle}
            </li>
          ))}
        </ol>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Guia rápido para deixar a galeria completa. Não bloqueia publicar — basta ter pelo menos 1 foto.
        </p>
      </div>
      <VehiclePhotoManager
        queueKey={`${adminId}:${draftScope}`}
        photos={photos}
        onChange={changePhotos}
        onUploadingChange={setPhotosUploading}
        listing={{
          brand,
          model,
          year: Number(yearModel) || new Date().getFullYear(),
        }}
      />
      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 border border-white/10 bg-ink px-3 py-2.5 text-sm text-cream transition touch-manipulation hover:border-brand/50">
        <input
          type="checkbox"
          name="hasVideo"
          defaultChecked={vehicle?.hasVideo ?? false}
          className="h-5 w-5 accent-brand"
        />
        Já temos vídeo deste veículo
      </label>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Não publica o vídeo no site. O visitante continua pedindo pelo WhatsApp.
        A marcação fica só neste cadastro.
      </p>
    </WizardSection>
  );
}
