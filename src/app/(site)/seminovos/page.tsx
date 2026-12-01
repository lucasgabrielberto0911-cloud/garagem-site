import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import {
  ActionRow,
  ButtonLink,
  Container,
  PageHeader,
  WhatsAppButton,
} from "@/components/site/ui";
import { SiteLeadHit } from "@/lib/funnel-events";
import { WHATSAPP_MESSAGES, site } from "@/lib/site";
import {
  CITIES_DIRECTORY_PATH,
  breadcrumbJsonLd,
  buildPageMetadata,
  itemListJsonLd,
} from "@/lib/seo";
import { enrichFirstPaintVehiclesWithLqip } from "@/lib/photo-lqip";
import { HOME_PRIORITY_COUNT } from "@/lib/stock-query";
import { getFeaturedVehicles } from "@/lib/vehicles";
import { MAX_HOME_FEATURED } from "@/lib/featured";

export const revalidate = 3600;

export const metadata: Metadata = buildPageMetadata({
  title: `Seminovos no Espírito Santo | ${site.name}`,
  description:
    "Encontre carros e motos seminovos no Espírito Santo. Atendemos Linhares, Aracruz e Grande Vitória e combinamos o atendimento pelo WhatsApp sobre compra ou troca.",
  path: "/seminovos",
});

export default async function SeminovosHubPage() {
  const featured = await enrichFirstPaintVehiclesWithLqip(
    await getFeaturedVehicles(MAX_HOME_FEATURED),
    HOME_PRIORITY_COUNT,
  );
  const path = "/seminovos";

  return (
    <div className="py-12 lg:py-16">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Seminovos", path },
        ])}
      />
      {featured.length > 0 && (
        <JsonLd
          data={itemListJsonLd(featured, {
            name: `Seminovos no Espírito Santo — ${site.name}`,
            path,
          })}
        />
      )}

      <Container>
        <PageHeader
          eyebrow={`${site.state} · Linhares, Aracruz e Grande Vitória`}
          title="Seminovos no Espírito Santo"
          description="Atendemos Linhares, Aracruz e Grande Vitória. Combinamos o atendimento pelo WhatsApp: explore os destaques, confira fotos e detalhes de cada anúncio e converse sobre compra ou troca."
        />

        <nav aria-label="Você está aqui" className="mt-4 text-xs text-cream/75">
          <Link href="/" className="transition hover:text-cream">
            Início
          </Link>
          <span className="mx-2">/</span>
          <span className="text-cream">Seminovos</span>
        </nav>

        <section className="mt-10">
          <h2 className="font-display text-xl font-semibold text-cream">
            Escolha seu próximo seminovo
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream/80">
            Consulte ano, quilometragem, câmbio e preço nas fichas dos veículos
            disponíveis. Para comparar todas as opções, acesse o estoque completo.
            Se pretende trocar, fale com a equipe sobre a avaliação do seu veículo.
          </p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-cream/80">
            Para saber como funciona o atendimento na sua região, veja as{" "}
            <Link href={CITIES_DIRECTORY_PATH} className="text-cream underline underline-offset-4 transition hover:text-brand">
              cidades atendidas pela Garagem
            </Link>
            .
          </p>
        </section>

        <section className="mt-12">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-cream">
                Em destaque agora
              </h2>
              <p className="mt-1.5 text-sm text-cream/75">
                Veículos disponíveis em destaque. Abra um anúncio para conhecer
                os detalhes e falar com a equipe pelo WhatsApp.
              </p>
            </div>
            <ButtonLink href="/estoque" variant="outline" className="sm:shrink-0">
              Ver estoque completo
            </ButtonLink>
          </div>
          <div className="mt-6">
            {featured.length === 0 ? (
              <p className="border border-dashed border-white/25 bg-ink/40 px-5 py-8 text-center text-sm text-cream/75">
                Estoque sendo montado. Chame no WhatsApp e diga o que você
                procura.
              </p>
            ) : (
              <VehicleGrid
                vehicles={featured}
                priorityCount={HOME_PRIORITY_COUNT}
                returnTo={path}
              />
            )}
          </div>
        </section>

        <div className="mt-12">
          <ActionRow className="sm:flex-wrap">
            <SiteLeadHit contentName="Seminovos ES">
              <WhatsAppButton
                trackingLabel="seminovos"
                message={WHATSAPP_MESSAGES.help}
              >
                Falar no WhatsApp
              </WhatsAppButton>
            </SiteLeadHit>
            <ButtonLink href="/estoque" variant="outline">
              Ver estoque
            </ButtonLink>
            <ButtonLink href="/vender" variant="outline">
              Quero vender ou trocar
            </ButtonLink>
          </ActionRow>
        </div>
      </Container>
    </div>
  );
}
