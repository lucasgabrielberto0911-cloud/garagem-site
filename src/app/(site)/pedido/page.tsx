import type { Metadata } from "next";
import Link from "next/link";
import { MissingModelForm } from "@/components/site/MissingModelForm";
import { buildPageMetadata } from "@/lib/seo";
import { site } from "@/lib/site";
import { STOCK_FILTER_KEYS } from "@/lib/stock-query";
import {
  wantedVehicleFormCopy,
  wantedVehicleDraftContext,
  type WantedVehicleQuery,
} from "@/lib/wanted-vehicle-page";

export const revalidate = 3600;

export const metadata: Metadata = buildPageMetadata({
  title: `Peça um seminovo em Linhares/ES | ${site.name}`,
  description: `Deixe o modelo que você procura na ${site.name}. Atendemos Linhares, Aracruz e Grande Vitória e chamamos você pelo WhatsApp quando aparecer.`,
  path: "/pedido",
});

type Query = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function PedidoPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const raw = await searchParams;
  const params: WantedVehicleQuery = {};
  for (const key of [...STOCK_FILTER_KEYS, "sem"] as const) {
    const value = first(raw[key])?.trim();
    if (value) params[key] = value;
  }
  const copy = wantedVehicleFormCopy(params);
  const draftContext = wantedVehicleDraftContext(params);

  return (
    <div className="wanted-vehicle-page py-12 lg:py-16" data-wanted-vehicle-page="">
      <div className="wanted-vehicle-sheet">
        <Link
          href={copy.pagePath}
          className="inline-flex min-h-11 items-center text-sm font-medium uppercase tracking-wider text-cream/80 transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="mr-2 text-brand-light" aria-hidden="true">
            ←
          </span>
          Voltar ao estoque
        </Link>
        <p className="mt-4 text-sm leading-relaxed text-cream/80">
          Confira o modelo e informe seu contato abaixo. O pedido só fica salvo após o envio e a confirmação nesta página.
        </p>
        <div className="mt-6">
          <MissingModelForm
            key={draftContext}
            idPrefix="pedido"
            rememberDraft
            draftContextKey={draftContext}
            sourcePage="estoque"
            title="Peça o carro que você procura"
            titleAs="h1"
            contextLabel={copy.contextLabel}
            pagePath={copy.pagePath}
            initialModel={copy.initialModel}
            initialPriceMax={copy.initialPriceMax}
            description={copy.description}
          />
        </div>
      </div>
    </div>
  );
}
