import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Link do card: prefetch fica desligado por padrão para não baixar 12 fichas de uma vez.
 * Só os cards da 1ª dobra (`priorityCount` no `VehicleGrid`) habilitam o prefetch.
 * O filtro/scroll da listagem fica em StockReturnCapture.
 */
export function StockVehicleLink({
  href,
  prefetch = false,
  className = "",
  children,
  ariaLabel,
  "aria-label": ariaLabelAttr,
}: {
  href: string;
  returnTo?: string;
  /** Só `true` nos cards da 1ª dobra; padrão `false` para não baixar a lista inteira. */
  prefetch?: boolean;
  className?: string;
  children: ReactNode;
  ariaLabel?: string;
  "aria-label"?: string;
}) {
  const accessibleLabel = ariaLabelAttr ?? ariaLabel;
  return (
    <Link
      href={href}
      prefetch={prefetch ? undefined : false}
      data-stock-card=""
      aria-label={accessibleLabel}
      className={`flex h-full flex-col outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt ${className}`}
    >
      {children}
    </Link>
  );
}
