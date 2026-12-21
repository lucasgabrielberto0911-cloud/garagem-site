import Link from "next/link";
import type { ReactNode } from "react";
import { IconWhatsApp } from "@/components/site/icons";
import { TrackedWhatsAppLink } from "@/components/site/TrackedWhatsAppLink";
import {
  whatsappCampaignFromLabel,
  whatsappUrl,
  type WhatsAppCampaign,
} from "@/lib/site";

/**
 * Larguras de leitura padronizadas do site. Todo conteúdo passa por aqui para
 * ficar centralizado e com a mesma margem lateral em qualquer página.
 */
const WIDTHS = {
  text: "max-w-3xl",
  narrow: "max-w-4xl",
  content: "max-w-[90rem]",
  header: "max-w-[90rem]",
} as const;

export type ContainerSize = keyof typeof WIDTHS;

export function Container({
  children,
  size = "content",
  className = "",
}: {
  children: ReactNode;
  size?: ContainerSize;
  className?: string;
}) {
  return (
    <div
      data-site-container=""
      className={`mx-auto w-full px-4 sm:px-6 lg:px-8 ${WIDTHS[size]} ${className}`}
    >
      {children}
    </div>
  );
}

const SPACING = {
  default: "py-14 lg:py-24",
  tight: "py-8 lg:py-16",
  /** Home: menos vão entre loja, estoque e atendimento. */
  snug: "py-6 lg:py-9",
  none: "",
} as const;

export function Section({
  children,
  className = "",
  size = "content",
  spacing = "default",
  id,
  belowFold,
}: {
  children: ReactNode;
  className?: string;
  size?: ContainerSize;
  spacing?: keyof typeof SPACING;
  id?: string;
  /** Marca blocos longos abaixo da 1ª dobra para `content-visibility: auto`. */
  belowFold?: boolean | "compact" | "tall";
}) {
  return (
    <section
      id={id}
      data-below-fold={belowFold === true ? "" : belowFold || undefined}
      className={`${SPACING[spacing]} ${className}`}
    >
      <Container size={size}>{children}</Container>
    </section>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  compact = false,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  /** No celular, título curto — a descrição volta no desktop. */
  compact?: boolean;
}) {
  return (
    <div className="text-left">
      {eyebrow ? (
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-light">
          {eyebrow}
        </p>
      ) : null}
      <h2 className="mt-1 font-display text-xl font-semibold leading-tight tracking-tight text-cream sm:text-2xl">
        {title}
      </h2>
      <div className="mt-2 h-px w-8 bg-brand" aria-hidden="true" />
      {description ? (
        <p
          className={`max-w-2xl text-sm leading-snug text-muted ${
            compact ? "mt-2 hidden lg:block" : "mt-2"
          }`}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

/** Cabeçalho padrão das páginas internas — sempre centralizado. */
export function PageHeader({
  eyebrow,
  title,
  description,
  headingAs = "h1",
  compact = false,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  /** Use `p` no loading.tsx para não duplicar H1 com a página. */
  headingAs?: "h1" | "p";
  /** Título e texto mais curtos no celular, para caber acima do chip de ajuda. */
  compact?: boolean;
}) {
  const Heading = headingAs;
  return (
    <header className="text-center">
      <p className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-brand-light">
        {eyebrow}
      </p>
      <Heading
        className={`mt-1.5 font-display font-bold leading-tight tracking-tight text-cream sm:text-4xl lg:mt-2 ${
          compact ? "text-2xl" : "text-3xl"
        }`}
      >
        {title}
      </Heading>
      <div className="mx-auto mt-2.5 h-0.5 w-16 bg-brand-gradient lg:mt-4" aria-hidden="true" />
      {description ? (
        <p className="mx-auto mt-3 max-w-2xl text-sm leading-snug text-muted sm:text-base lg:mt-5 lg:leading-relaxed">
          {description}
        </p>
      ) : null}
    </header>
  );
}

export function WhatsAppButton({
  message,
  children = "Falar no WhatsApp",
  size = "md",
  variant = "solid",
  className = "",
  trackingLabel = "site",
  campaign,
  content,
  vehicleId,
  slug,
  pageOrigin,
}: {
  message?: string;
  children?: ReactNode;
  size?: "md" | "lg";
  variant?: "solid" | "outline";
  className?: string;
  trackingLabel?: string;
  campaign?: WhatsAppCampaign;
  content?: string;
  vehicleId?: string;
  slug?: string;
  pageOrigin?: string;
}) {
  const sizing =
    size === "lg"
      ? "min-h-[56px] px-7 py-4 text-sm sm:text-base"
      : "min-h-[48px] px-5 py-3 text-xs sm:text-sm";
  // CTA principal de WhatsApp: fundo verde oficial (#25D366) com texto escuro para
  // alto contraste e distinção dos CTAs vermelhos da marca (ex.: assistente e ver estoque).
  const look =
    variant === "solid"
      ? "bg-[#25D366] text-asphalt shadow-[0_8px_24px_rgba(37,211,102,0.28)] hover:bg-[#1FB858] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt active:bg-[#1BA84E]"
      : "border border-white/20 text-cream hover:border-[#25D366]/70 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt";

  return (
    <TrackedWhatsAppLink
      href={whatsappUrl(message, {
        campaign: campaign ?? whatsappCampaignFromLabel(trackingLabel),
        content: content ?? slug,
        car: slug ?? content,
      })}
      trackingLabel={trackingLabel}
      vehicleId={vehicleId}
      slug={slug}
      pageOrigin={pageOrigin}
      className={`inline-flex items-center justify-center gap-2.5 font-display font-semibold uppercase tracking-wide transition touch-manipulation ${sizing} ${look} ${className}`}
    >
      <IconWhatsApp
        className={`shrink-0 ${size === "lg" ? "h-5 w-5" : "h-4 w-4"}`}
      />
      {children}
    </TrackedWhatsAppLink>
  );
}

export function ButtonLink({
  href,
  children,
  size = "md",
  variant = "solid",
  className = "",
}: {
  href: string;
  children: ReactNode;
  size?: "md" | "lg";
  variant?: "solid" | "outline";
  className?: string;
}) {
  const sizing =
    size === "lg"
      ? "min-h-[52px] px-7 py-4 text-sm sm:text-base"
      : "min-h-[48px] px-5 py-3 text-xs sm:text-sm";
  const look =
    variant === "solid"
      ? "bg-cream text-asphalt hover:bg-white"
      : "border border-white/20 text-cream hover:border-brand hover:bg-white/5";

  return (
    <Link
      href={href}
      prefetch={false}
      className={`inline-flex items-center justify-center gap-2.5 font-display font-semibold uppercase tracking-wide transition touch-manipulation ${sizing} ${look} ${className}`}
    >
      {children}
    </Link>
  );
}

/** Linha de botões centralizada, com quebra previsível no mobile. */
export function ActionRow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center ${className}`}
    >
      {children}
    </div>
  );
}
