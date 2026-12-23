import { SiteShell } from "@/components/site/SiteShell";

// A home e o estoque mostram as fotos no HTML inicial, sem o loading global,
// e emitem o próprio AutoDealer único (a home inclui depoimentos reais).
export default function CatalogLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <SiteShell includeBusinessJsonLd={false}>{children}</SiteShell>;
}
