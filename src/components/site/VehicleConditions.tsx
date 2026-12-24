import { IconClipboardCheck, IconFileText, IconShieldCheck } from "@/components/site/icons";
import {
  adaptVehicleConditionsForVehicle,
  isPlaceholderCopy,
  neutralizeVehicleCopy,
  publicStoreInspectionText,
  publishedConditionItems,
  type ConditionItem,
  type VehicleConditionsContent,
} from "@/lib/vehicle-conditions";

const ICONS = [IconShieldCheck, IconFileText, IconClipboardCheck];

function isLabel(item: ConditionItem, label: string) {
  return item.label.toLocaleLowerCase("pt-BR") === label;
}

function conditionText(item: ConditionItem, warranty: string | null, electric = false) {
  if (isLabel(item, "vistoria da loja")) {
    return publicStoreInspectionText(item.text, { electric });
  }
  if (isLabel(item, "garantia") && warranty) return warranty;
  return item.text;
}

/**
 * Garantia compacta da coluna direita (desktop). Usa os mesmos dados do painel
 * que o bloco mobile (`VehicleMobileDossier`): título, itens editados e itens ocultados.
 */
export function VehicleConditions({
  vehicleWarranty,
  conditions,
  electric = false,
  isMoto = false,
}: {
  vehicleWarranty?: string | null;
  conditions: VehicleConditionsContent;
  electric?: boolean;
  isMoto?: boolean;
}) {
  const warranty = neutralizeVehicleCopy(vehicleWarranty?.trim() ?? "", { isMoto }) || null;
  const effectiveConditions = adaptVehicleConditionsForVehicle(conditions, {
    electric,
    isMoto,
    vehicleWarranty: warranty,
  });
  const items = publishedConditionItems(effectiveConditions.items);
  const intro = isPlaceholderCopy(effectiveConditions.intro)
    ? ""
    : effectiveConditions.intro.trim();
  if (items.length === 0 && !intro) return null;

  return (
    <section
      aria-label={effectiveConditions.title}
      className="hidden border-t border-white/[0.12] pt-5 lg:mt-6 lg:block"
    >
      <h2 className="font-display text-lg font-bold tracking-tight text-cream">
        {effectiveConditions.title}
      </h2>
      {items.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {items.map((item, index) => {
            const Icon = ICONS[index % ICONS.length];
            return (
              <li
                key={`${item.label}-${index}`}
                className="flex items-start gap-2.5 text-sm leading-snug"
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-light" />
                <span>
                  <span className="font-display font-semibold text-cream">{item.label}</span>
                  <span className="text-cream/85">
                    {" · "}
                    {conditionText(item, warranty, electric)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 line-clamp-3 text-sm leading-snug text-cream/85">{intro}</p>
      )}
    </section>
  );
}
