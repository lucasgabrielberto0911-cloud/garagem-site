import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { ChatOpenButton } from "@/components/site/ChatOpenButton";
import { FaqExplorer } from "@/components/site/FaqExplorer";
import { WantedVehicleCta } from "@/components/site/WantedVehicleCta";
import { Container, PageHeader, WhatsAppButton } from "@/components/site/ui";
import { SiteLeadHit } from "@/lib/funnel-events";
import { breadcrumbJsonLd, buildPageMetadata, faqJsonLd } from "@/lib/seo";
import { WHATSAPP_MESSAGES, site } from "@/lib/site";
import { getPublishedFaq } from "@/lib/site-content";

export const revalidate = 3600;

export const metadata: Metadata = buildPageMetadata({
  title: `Dúvidas frequentes | ${site.name}`,
  description: `Como funciona a compra, a troca, o financiamento e a documentação na ${site.name} — seminovos em ${site.region}.`,
  path: "/faq",
});

export default async function FaqPage() {
  const items = await getPublishedFaq();
  return (
    <div className="py-12 lg:py-16">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Dúvidas frequentes", path: "/faq" },
        ])}
      />
      <JsonLd data={faqJsonLd(items)} />

      <Container>
        <PageHeader
          eyebrow="Dúvidas frequentes"
          title="Tudo que perguntam antes de comprar"
          description="Busque por palavra-chave ou filtre por categoria. O assistente compara o estoque no site; para financiamento, troca ou fechar negócio, chame no WhatsApp."
        />

        <div id="financiamento" className="mt-8 lg:mt-10 scroll-mt-28">
          <FaqExplorer items={items} />
        </div>

        <div
          data-below-fold="compact"
          className="mt-10 border border-brand/40 bg-ink p-6 text-center sm:p-8"
        >
          <h2 className="font-display text-lg font-semibold text-cream sm:text-xl">
            Ficou com outra dúvida?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted">
            Compare o estoque no assistente. Para financiamento, troca ou
            fechamento, fale com a gente no WhatsApp.
          </p>
          <div className="mt-5 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <ChatOpenButton source="faq" variant="outline" />
            <SiteLeadHit contentName="FAQ">
              <WhatsAppButton
                size="lg"
                trackingLabel="faq"
                message={WHATSAPP_MESSAGES.general}
              >
                Falar com a {site.name}
              </WhatsAppButton>
            </SiteLeadHit>
          </div>
        </div>

        <div data-below-fold="compact" className="mt-10">
          <WantedVehicleCta />
        </div>
      </Container>
    </div>
  );
}
