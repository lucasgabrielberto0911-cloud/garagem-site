import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { Container, PageHeader } from "@/components/site/ui";
import { getStockLandingHistory } from "@/lib/stock-landing-data";
import { stockLandingLinks } from "@/lib/stock-landings";
import { breadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
export const revalidate = 3600;
export const metadata = buildPageMetadata({
  title: "Marcas e modelos de seminovos | Garagem",
  description:
    "Explore o estoque e o histórico público de carros e motos seminovos da Garagem por marca e modelo no Espírito Santo.",
  path: "/modelos",
});
export default async function Page() {
  const links = stockLandingLinks(await getStockLandingHistory());
  return <Container className="py-12"><JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Marcas e modelos", path: "/modelos" }])} /><PageHeader eyebrow="Garagem · Espírito Santo" title="Marcas e modelos" description="Seleções geradas dos anúncios reais da Garagem, incluindo histórico de vendidos." /><ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{links.map(link => <li key={link.path}><Link className="flex min-h-14 items-center justify-between gap-3 break-words border border-white/20 bg-ink p-4 font-display text-cream transition hover:border-brand hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" href={link.path}><span>{link.label}{link.path.startsWith("/marca/") ? " · marca" : ""}</span><span aria-hidden="true" className="text-brand-light">→</span></Link></li>)}</ul>{!links.length && <p className="mt-8 text-cream/75">Nenhuma seleção disponível agora.</p>}</Container>;
}
