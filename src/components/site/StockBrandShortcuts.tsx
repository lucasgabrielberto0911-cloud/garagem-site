import Link from "next/link";
import { stockBrandShortcutLinks } from "@/lib/stock-landings";

/**
 * Chips pequenos no topo do estoque: cada marca abre a landing ISR.
 * Rolagem horizontal no celular; sem filtro por query (a lista de `/estoque` continua ISR).
 */
export function StockBrandShortcuts({
  brands,
}: {
  brands: Iterable<string | null | undefined>;
}) {
  const links = stockBrandShortcutLinks(brands);
  if (links.length === 0) return null;

  return (
    <nav
      data-stock-brand-shortcuts=""
      aria-label="Filtrar estoque por marca"
      className="mb-3"
    >
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-cream/70">
        Filtrar por marca
      </p>
      <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {links.map((link) => (
          <li key={link.href} className="shrink-0">
            <Link
              href={link.href}
              prefetch={false}
              className="inline-flex min-h-11 items-center border border-white/20 bg-ink px-2.5 font-display text-xs font-semibold text-cream transition hover:border-brand hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {link.label}
            </Link>
          </li>
        ))}
        <li className="shrink-0">
          <Link
            href="/modelos"
            prefetch={false}
            className="inline-flex min-h-11 items-center px-2.5 font-display text-xs font-semibold text-cream/80 underline decoration-white/30 underline-offset-4 transition hover:text-cream hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Todas as marcas
          </Link>
        </li>
      </ul>
    </nav>
  );
}
