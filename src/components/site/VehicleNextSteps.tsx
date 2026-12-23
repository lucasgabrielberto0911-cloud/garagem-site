/**
 * Bloco compacto de próximos passos exibido somente para veículos disponíveis,
 * orientando o cliente no caminho até o WhatsApp, avaliação ou visita.
 */
const NEXT_STEPS = [
  {
    step: 1,
    title: "Peça o vídeo no WhatsApp",
    description: "Receba detalhes atualizados e tire suas dúvidas.",
  },
  {
    step: 2,
    title: "Avalie troca ou financiamento",
    description: "Análise de crédito e avaliação do seu usado pelo WhatsApp.",
  },
  {
    step: 3,
    title: "Combine visita ou entrega",
    description: "Atendemos Linhares, Aracruz e Grande Vitória.",
  },
] as const;

export function VehicleNextSteps({
  status,
  className = "",
}: {
  status?: string | null;
  className?: string;
}) {
  if (status !== "disponivel") return null;

  return (
    <section
      aria-label="Próximos passos"
      data-next-steps=""
      className={`rounded-lg border border-white/15 bg-ink px-4 py-3.5 ${className}`}
    >
      <h2 className="font-display text-sm font-semibold tracking-tight text-cream">
        Próximos passos
      </h2>
      <ol className="mt-3 space-y-2.5">
        {NEXT_STEPS.map(({ step, title, description }) => (
          <li key={step} className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/10 font-display text-sm font-semibold leading-none tabular-nums text-brand-light ring-1 ring-brand/20"
            >
              {step}
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold leading-snug text-cream">
                {title}
              </p>
              <p className="mt-0.5 text-sm leading-snug text-muted">
                {description}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
