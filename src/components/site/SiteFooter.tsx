import Link from "next/link";
import { SiteWordmark } from "@/components/site/SiteWordmark";
import { TrackedWhatsAppLink } from "@/components/site/TrackedWhatsAppLink";
import { Container, WhatsAppButton } from "@/components/site/ui";
import { SiteLeadHit } from "@/lib/funnel-events";
import {
  IconClock,
  IconInstagram,
  IconMail,
  IconMapPin,
  IconPhone,
  IconWhatsApp,
} from "@/components/site/icons";
import {
  NAV_LINKS,
  PHONES,
  SECONDARY_LINKS,
  SERVICES,
  configuredMapsUrl,
  emailChannelCopy,
  telUrl,
  whatsappUrl,
} from "@/lib/site";
import { CITIES_DIRECTORY_PATH } from "@/lib/seo";
import { getGoogleReviews } from "@/lib/site-content";
import { getPublicSite } from "@/lib/site-settings";

/**
 * Navegação do rodapé no celular: sem destino repetido (Compra = Estoque,
 * Venda e Troca = Vender/Trocar) e sem Privacidade, que já está na linha final.
 */
const MOBILE_FOOTER_LINKS = [
  ...NAV_LINKS,
  ...SECONDARY_LINKS,
  ...SERVICES,
].filter(
  (link, index, all) =>
    link.href !== "/privacidade" &&
    all.findIndex((other) => other.href === link.href) === index,
);

const DESKTOP_NAV_ALL = [...NAV_LINKS, ...SECONDARY_LINKS];

export async function SiteFooter() {
  const [site, google] = await Promise.all([
    getPublicSite(),
    getGoogleReviews(),
  ]);
  const year = new Date().getFullYear();
  const mapsUrl = configuredMapsUrl(site.googleMapsUrl, google.profileUrl);
  const emailCopy = emailChannelCopy(site.email);

  return (
    <footer data-below-fold="tall" className="border-t border-white/10 bg-ink">
      <Container className="py-12 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[1.15fr_1.35fr_0.85fr_1.15fr] lg:items-start lg:gap-8 lg:text-left">
          <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
            <SiteWordmark size="footer" />
            <div
              className="mt-4 h-0.5 w-14 bg-brand-gradient"
              aria-hidden="true"
            />
            <p className="mt-4 max-w-sm font-display text-base font-semibold leading-snug text-cream">
              Seminovos com procedência
            </p>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-cream/75">
              Atendemos Linhares, Aracruz e Grande Vitória · todos os dias, das
              8h às 23h. Combinamos o atendimento pelo WhatsApp, incluindo
              visita, entrega ou retirada.
            </p>
            <a
              href={site.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm text-cream/80 transition hover:text-cream"
            >
              <IconInstagram className="h-4 w-4 shrink-0" />
              {site.instagram}
            </a>
            {mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 text-sm text-cream/80 transition hover:text-cream"
              >
                <IconMapPin className="h-4 w-4 shrink-0" />
                Google Maps
              </a>
            ) : null}
          </div>

          <div className="hidden sm:block">
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-cream">
              Navegação
            </h2>
            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-0.5">
              {DESKTOP_NAV_ALL.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    prefetch={false}
                    className="inline-flex min-h-[44px] items-center text-sm text-muted transition hover:text-cream"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden sm:block">
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-cream">
              Serviços
            </h2>
            <ul className="mt-4 space-y-0.5">
              {SERVICES.map((service) => (
                <li key={service.label}>
                  <Link
                    href={service.href}
                    prefetch={false}
                    className="inline-flex min-h-[44px] items-center text-sm text-muted transition hover:text-cream"
                  >
                    {service.label}
                  </Link>
                </li>
              ))}
            </ul>
            <h2 className="mt-6 font-display text-xs font-semibold uppercase tracking-[0.16em] text-cream">
              Cidades
            </h2>
            <ul className="mt-3 space-y-0.5">
              {[
                { href: "/seminovos/linhares", label: "Linhares" },
                { href: "/seminovos/aracruz", label: "Aracruz" },
                { href: "/seminovos/grande-vitoria", label: "Grande Vitória" },
              ].map((region) => (
                <li key={region.href}>
                  <Link
                    href={region.href}
                    prefetch={false}
                    className="inline-flex min-h-[44px] items-center text-sm text-muted transition hover:text-cream"
                  >
                    {region.label}
                  </Link>
                </li>
              ))}
            </ul>
            <Link
              href={CITIES_DIRECTORY_PATH}
              prefetch={false}
              className="mt-3 inline-flex min-h-11 items-center justify-center bg-white/[0.06] px-4 text-sm text-cream transition hover:bg-white/[0.12]"
            >
              Ver cidades
            </Link>
          </div>

          <div className="hidden sm:block">
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-cream">
              Contato
            </h2>
            <ul className="mt-4 space-y-1 text-sm text-muted">
              <li>
                <TrackedWhatsAppLink
                  href={whatsappUrl()}
                  trackingLabel="footer"
                  className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-cream transition hover:text-[#25D366]"
                >
                  <IconWhatsApp className="h-4 w-4 shrink-0 text-[#25D366]" />
                  <span>WhatsApp</span>
                </TrackedWhatsAppLink>
              </li>
              {PHONES.map((phone, index) => (
                <li key={phone.digits}>
                  <a
                    href={telUrl(index)}
                    className="inline-flex min-h-[44px] items-center gap-2.5 tabular-nums transition hover:text-cream"
                  >
                    <IconPhone className="h-4 w-4 shrink-0 text-brand-light" />
                    <span>{phone.label}</span>
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={`mailto:${site.email}`}
                  className="inline-flex min-h-[44px] items-start gap-2.5 py-2.5 transition hover:text-cream"
                >
                  <IconMail className="mt-0.5 h-4 w-4 shrink-0 text-brand-light" />
                  <span className="flex min-w-0 flex-col">
                    <span className="break-words">{site.email}</span>
                    <span className="text-[11px] text-muted">{emailCopy.hint}</span>
                  </span>
                </a>
              </li>
              {mapsUrl ? (
                <li>
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2.5 transition hover:text-cream"
                  >
                    <IconMapPin className="h-4 w-4 shrink-0 text-brand-light" />
                    <span>Google Maps</span>
                  </a>
                </li>
              ) : null}
              <li className="flex items-start gap-2.5 py-2">
                <IconMapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-light" />
                <span>{site.address}</span>
              </li>
              <li className="flex items-center gap-2.5 py-1.5 text-xs">
                <IconClock className="h-4 w-4 shrink-0 text-brand-light" />
                <span>{site.hours}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Mobile: contato essencial + atalho para a lista de cidades */}
        <div className="mt-8 space-y-3 text-center sm:hidden">
          <nav aria-label="Navegação do rodapé" className="mb-5">
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-cream">
              Navegação e serviços
            </h2>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-left">
              {MOBILE_FOOTER_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    prefetch={false}
                    className="flex min-h-11 items-center bg-white/[0.04] px-3 text-sm text-cream/85 transition hover:bg-white/[0.08] hover:text-cream"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <SiteLeadHit contentName="Rodapé">
            <WhatsAppButton
              size="md"
              className="w-full"
              trackingLabel="footer"
            >
              Falar no WhatsApp
            </WhatsAppButton>
          </SiteLeadHit>
          {PHONES.map((phone, index) => (
            <a
              key={phone.digits}
              href={telUrl(index)}
              className="flex min-h-[48px] items-center justify-center gap-2 bg-white/[0.04] text-sm tabular-nums text-cream transition hover:bg-white/[0.08] touch-manipulation"
            >
              <IconPhone className="h-4 w-4 text-brand-light" />
              {phone.label}
            </a>
          ))}
          <a
            href={`mailto:${site.email}`}
            className="flex min-h-[48px] items-center justify-center gap-2 bg-white/[0.04] px-3 text-sm text-cream transition hover:bg-white/[0.08] touch-manipulation"
          >
            <IconMail className="h-4 w-4 shrink-0 text-brand-light" />
            <span className="break-words">{site.email}</span>
          </a>
          <Link
            href={CITIES_DIRECTORY_PATH}
            prefetch={false}
            className="flex min-h-[48px] items-center justify-center bg-white/[0.04] text-sm text-cream transition hover:bg-white/[0.08] touch-manipulation"
          >
            Ver cidades
          </Link>
          <p className="pt-1 text-xs text-cream/75">{site.hours}</p>
        </div>

        <div className="mt-10 h-px w-full bg-white/10" aria-hidden="true" />

        <div className="mt-5 flex flex-col items-center gap-2 text-center text-xs text-muted lg:flex-row lg:justify-between lg:text-left">
          <div>
            <p>
              © {year} {site.name}. Todos os direitos reservados.
            </p>
            <p className="mt-1">
              {site.legalName} — CNPJ {site.cnpj}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link href="/privacidade" prefetch={false} className="inline-flex min-h-11 items-center px-2 transition hover:text-cream lg:min-h-0 lg:px-0">
              Privacidade
            </Link>
            <Link href="/faq" prefetch={false} className="hidden min-h-11 items-center px-2 sm:inline-flex transition hover:text-cream lg:min-h-0 lg:px-0">
              Dúvidas
            </Link>
          </div>
        </div>
      </Container>
    </footer>
  );
}
