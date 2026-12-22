import { canonicalSlugRedirect, stockLandingLinks } from "@/lib/stock-landings";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { AeoDirectAnswer } from "@/components/site/AeoDirectAnswer";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import { SiteLeadHit } from "@/lib/funnel-events";
import {
  ActionRow,
  ButtonLink,
  Container,
  PageHeader,
  WhatsAppButton,
} from "@/components/site/ui";
import { site } from "@/lib/site";
import { cityPageStockCopy } from "@/lib/city-showcase";
import { getCityLocalContent } from "@/lib/city-local-content";
import {
  CITIES_DIRECTORY_PATH,
  SERVICE_CITIES,
  breadcrumbJsonLd,
  faqJsonLd,
  getServiceCity,
  itemListJsonLd,
  serviceCityJsonLd,
} from "@/lib/seo";
import { enrichVehiclesWithLqip } from "@/lib/photo-lqip";
import { buildStockPageMetadata } from "@/lib/stock-page-metadata";
import { HOME_PRIORITY_COUNT } from "@/lib/stock-query";
import { getCityShowcaseVehicles } from "@/lib/vehicles";

export const revalidate = 3600;

type Params = { cidade: string };

export function generateStaticParams() {
  return SERVICE_CITIES.map((c) => ({ cidade: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { cidade } = await params;
  const redirect = canonicalSlugRedirect("seminovos", cidade);
  if (redirect) {
    permanentRedirect(redirect);
  }
  const city = getServiceCity(cidade);
  if (!city) return {};
  const local = getCityLocalContent(city.slug);
  const vehicles = await getCityShowcaseVehicles();
  return buildStockPageMetadata({
    title: local?.title ?? `Seminovos em ${city.name} | ${site.name}`,
    description: local?.description ?? city.metaDescription,
    path: `/seminovos/${city.slug}`,
    vehicles,
  });
}

export default async function SeminovosCidadePage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { cidade } = await params;
  const redirect = canonicalSlugRedirect("seminovos", cidade);
  if (redirect) {
    permanentRedirect(redirect);
  }
  const city = getServiceCity(cidade);
  if (!city) notFound();

  const path = `/seminovos/${city.slug}`;
  const stock = cityPageStockCopy(city.name);
  const local = getCityLocalContent(city.slug);
  const faqs = [...city.faqs, ...(local?.faqs ?? [])].map((item) => ({
    question: item.question,
    answer: item.answer,
  }));
  const featured = await getCityShowcaseVehicles().then((list) =>
    enrichVehiclesWithLqip(list, { limit: 6 }),
  );

  return (
    <div className="py-12 lg:py-16">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Seminovos", path: "/seminovos" },
          { name: `Seminovos em ${city.name}`, path },
        ])}
      />
      <JsonLd data={serviceCityJsonLd(city)} />
      <JsonLd data={faqJsonLd(faqs)} />
      {featured.length > 0 && (
        <JsonLd
          data={itemListJsonLd(featured, {
            name: `Seminovos em ${city.name} — ${site.name}`,
            path,
          })}
        />
      )}

      <Container>
        <PageHeader
          eyebrow={`${city.name} · ${site.state}`}
          title={`Seminovos em ${city.name}`}
          description={city.lead}
        />

        <nav
          aria-label="Você está aqui"
          className="mt-4 text-xs text-cream/75"
        >
          <Link href="/" className="transition hover:text-cream">
            Início
          </Link>
          <span className="mx-2">/</span>
          <Link href="/seminovos" className="transition hover:text-cream">
            Seminovos
          </Link>
          <span className="mx-2">/</span>
          <span className="text-cream">{city.name}</span>
        </nav>

        <AeoDirectAnswer
          className="mt-6"
          text={`A Garagem atende ${city.slug === "grande-vitoria" ? "a Grande Vitória" : city.slug === "serra" ? "a Serra" : city.name} (${site.stateCode}) com estoque unificado de carros e motos seminovos no site. Cada ficha exibe fotos reais, quilometragem e preço dos veículos disponíveis, com vídeo sob pedido pelo WhatsApp. Combinamos visita, entrega ou retirada, além de avaliação de troca, pelo WhatsApp, todos os dias das 8h às 23h.`}
        />

        <section className="mt-10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-cream">
                {stock.heading}
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-cream/80">
                {stock.intro}
              </p>
            </div>
            <ButtonLink href={stock.stockHref} variant="outline" className="sm:shrink-0">
              {stock.stockLabel}
            </ButtonLink>
          </div>
          <div className="mt-6">
            {featured.length === 0 ? (
              <p className="border border-dashed border-white/25 bg-ink/40 px-5 py-8 text-center text-sm leading-relaxed text-cream/75">
                {stock.empty}
              </p>
            ) : (
              <VehicleGrid
                vehicles={featured.slice(0, 6)}
                priorityCount={HOME_PRIORITY_COUNT}
                returnTo={path}
              />
            )}
          </div>
        </section>

        <section className="mt-12 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-5 text-sm leading-relaxed text-cream/80">
            {city.paragraphs.map((text) => (
              <p key={text.slice(0, 40)}>{text}</p>
            ))}
            <ul className="list-disc space-y-2 pl-5">
              {city.bullets.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <aside className="border border-white/20 bg-ink p-5 sm:p-6">
            <p className="font-display text-sm font-semibold uppercase tracking-wider text-cream">
              Vídeo ou visita
            </p>
            <p className="mt-2 text-sm text-cream/80">
              A ficha tem a foto, o preço e o que o anúncio confirma. Se quiser
              um vídeo ou combinar uma visita em {city.name}, chama no WhatsApp
              da loja — {site.whatsappLabel}.
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <SiteLeadHit contentName={`Seminovos ${city.name}`}>
                <WhatsAppButton
                  trackingLabel="seminovos"
                  message={stock.whatsappMessage}
                >
                  Falar no WhatsApp
                </WhatsAppButton>
              </SiteLeadHit>
              <ButtonLink href="/estoque" variant="outline">
                Ver estoque completo
              </ButtonLink>
            </div>
          </aside>
        </section>

        {local ? (
          <section className="mt-12 max-w-3xl">
            <h2 className="font-display text-xl font-semibold text-cream">
              {local.heading}
            </h2>
            <div className="mt-4 space-y-4 text-sm leading-relaxed text-cream/80">
              {local.paragraphs.map((text) => (
                <p key={text.slice(0, 40)}>{text}</p>
              ))}
            </div>
            <ul className="mt-5 flex flex-wrap gap-x-5">
              {[
                { href: "/estoque", label: "Ver o estoque completo" },
                { href: "/vender", label: "Vender ou trocar meu veículo" },
                { href: "/guia/financiamento-seminovos-linhares", label: "Guia de financiamento" },
                { href: "/guia/troca-com-volta", label: "Guia de troca com volta" },
                { href: "/guia/comparativos-estoque", label: "Comparativos do estoque" },
              ].map((item) => (
                <li key={item.href}>
                  <Link className="inline-flex min-h-11 items-center text-sm text-cream underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" href={item.href}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {city.steps ? (
          <section className="mt-12">
            <h2 className="font-display text-xl font-semibold text-cream">
              Como funciona o atendimento em {city.name}
            </h2>
            <ol className="mt-5 grid gap-3 sm:grid-cols-2">
              {city.steps.map((step, index) => (
                <li key={step.title} className="border border-white/20 bg-ink p-5">
                  <span className="font-display text-sm font-semibold text-brand-light">
                    {index + 1}
                  </span>
                  <p className="mt-1 font-display text-sm font-semibold text-cream">
                    {step.title}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-cream/80">
                    {step.text}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <section className="mt-12">
          <h2 className="font-display text-xl font-semibold text-cream">
            Dúvidas rápidas — {city.name}
          </h2>
          <div className="mt-5 space-y-3">
            {faqs.map((item) => (
              <details
                key={item.question}
                className="group border border-white/20 bg-ink open:border-brand/40"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 font-display text-sm font-semibold text-cream marker:content-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand [&::-webkit-details-marker]:hidden">
                  <span>{item.question}</span>
                  <span aria-hidden="true" className="shrink-0 text-cream/75 transition-transform group-open:rotate-180">⌄</span>
                </summary>
                <p className="border-t border-white/15 px-4 py-3 text-sm leading-relaxed text-cream/80">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        <nav aria-label="Outras cidades atendidas" className="mt-12 flex flex-wrap gap-x-5">{SERVICE_CITIES.filter(item => item.slug !== city.slug).map(item => <Link className="inline-flex min-h-11 items-center text-sm text-cream/80 underline transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" key={item.slug} href={`/seminovos/${item.slug}`}>{item.name}</Link>)}</nav>
        <nav aria-label="Modelos disponíveis" className="mt-6 flex flex-wrap gap-x-5">{stockLandingLinks(featured).filter(item => item.path.startsWith("/modelo/")).map(item => <Link className="inline-flex min-h-11 items-center text-sm text-cream/80 underline transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" key={item.path} href={item.path}>{item.label}</Link>)}</nav>
        <div className="mt-12 flex justify-center">
          <ButtonLink href={CITIES_DIRECTORY_PATH} variant="outline">
            Ver cidades
          </ButtonLink>
        </div>

        <div className="mt-12">
          <ActionRow>
            <ButtonLink href="/estoque">Ver estoque</ButtonLink>
            <ButtonLink href="/vender" variant="outline">
              Quero vender ou trocar
            </ButtonLink>
          </ActionRow>
        </div>
      </Container>
    </div>
  );
}
