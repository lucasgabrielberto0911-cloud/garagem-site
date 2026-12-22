export type AeoDirectAnswerProps = {
  text: string;
  label?: string;
  className?: string;
  /** Usa tipografia >= 16px em todo o bloco (ex.: /troca). */
  size?: "default" | "large";
};

/**
 * Bloco enxuto "Resumo direto" para AEO (answer-first):
 * 2–3 frases factuais e objetivas no topo de páginas informativas.
 */
export function AeoDirectAnswer({
  text,
  label = "Resumo direto",
  className = "",
  size = "default",
}: AeoDirectAnswerProps) {
  const large = size === "large";

  return (
    <aside
      aria-label={label}
      data-aeo-direct-answer=""
      className={`mx-auto max-w-3xl rounded-xl bg-ink/85 px-5 py-4 text-left shadow-[0_12px_28px_-14px_rgba(0,0,0,0.8)] ${className}`.trim()}
    >
      <div className="mb-2 flex items-center gap-2.5">
        <span aria-hidden="true" className="h-3.5 w-0.5 rounded-full bg-brand" />
        <p
          className={`font-display font-semibold uppercase tracking-[0.14em] text-brand-light ${
            large ? "text-base" : "text-xs"
          }`}
        >
          {label}
        </p>
      </div>
      <p
        className={`leading-relaxed text-cream/90 ${
          large ? "text-base" : "text-sm sm:text-base"
        }`}
      >
        {text}
      </p>
    </aside>
  );
}
