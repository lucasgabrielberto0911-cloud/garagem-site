import { IconClipboardCheck, IconHandshake, IconMapPin, IconShieldCheck } from "@/components/site/icons";
import { vehicleWarrantyNote } from "@/lib/vehicle-conditions";

/**
 * Faixa de confiança da ficha: garantia (a do veículo, se cadastrada), vistoria,
 * financiamento em até 60x (sem valor de parcela) e cidade da loja. `compact`
 * é a versão da primeira tela do celular: sem bordas e sem a cidade, que
 * aparece em "Atendimento". No desktop o selo "Vistoriado pela Garagem" já
 * fica perto do preço, então não se repete aqui.
 */
export function VehicleTrustNotes({
  className = "",
  warranty,
  compact = false,
  isMoto = false,
  electric = false,
}: {
  className?: string;
  warranty?: string | null;
  compact?: boolean;
  isMoto?: boolean;
  electric?: boolean;
}) {
  // No mobile (< 1024px), `globals.css` oculta `li:nth-child(3)` dentro de `.ficha-mobile-sheet`.
  // Por isso, quando `!compact`, "Linhares/ES" ocupa a 3ª posição do DOM (com `lg:order-4` no desktop)
  // e "Financiamos em até 60x" permanece visível em todos os tamanhos de tela (com `lg:order-3`).
  const notes = [
    { Icon: IconClipboardCheck, label: "Vistoriado pela Garagem", badge: true, orderClass: "" },
    { Icon: IconShieldCheck, label: vehicleWarrantyNote(warranty, { electric, isMoto }), badge: false, orderClass: "lg:order-2" },
    ...(compact ? [] : [{ Icon: IconMapPin, label: "Linhares/ES", badge: false, orderClass: "lg:order-4" }]),
    { Icon: IconHandshake, label: "Financiamos em até 60x", badge: false, orderClass: "lg:order-3" },
  ];
  return (
    <ul
      aria-label="Garantia, vistoria e financiamento"
      data-trust-notes=""
      className={`grid gap-0.5 lg:gap-1.5 ${compact ? "" : "border-y border-white/[0.12] py-3"} ${className}`}
    >
      {notes.map(({ Icon, label, badge, orderClass }) => (
        <li
          key={label}
          data-vistoriado-seal={badge ? "" : undefined}
          className={`flex items-center gap-2 text-left text-sm leading-tight lg:leading-snug ${orderClass} ${
            badge
              ? "font-display font-semibold text-cream lg:hidden"
              : compact
                ? "text-cream"
                : "text-cream/95"
          }`}
        >
          <Icon className="h-4 w-4 shrink-0 text-brand-light" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
        </li>
      ))}
    </ul>
  );
}
