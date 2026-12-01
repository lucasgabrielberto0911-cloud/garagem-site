import { absoluteUrl, pageCanonicalPath } from "@/lib/seo";
import { site } from "@/lib/site";

export type HowToStepInput = {
  /** Âncora HTML opcional (`id` do item na página) para link direto da etapa. */
  id?: string;
  name: string;
  text: string;
};

export type HowToJsonLdInput = {
  name: string;
  description: string;
  path: string;
  steps: readonly HowToStepInput[];
};

export type HowToStepJsonLd = {
  "@type": "HowToStep";
  position: number;
  name: string;
  text: string;
  url?: string;
};

export type HowToJsonLd = {
  "@context": "https://schema.org";
  "@type": "HowTo";
  "@id": string;
  mainEntityOfPage: {
    "@type": "WebPage";
    "@id": string;
  };
  isPartOf: {
    "@id": string;
  };
  name: string;
  description: string;
  url: string;
  inLanguage: "pt-BR";
  step: HowToStepJsonLd[];
};

export type ComoFuncionaStepKey =
  | "vistoria"
  | "preparacao"
  | "video"
  | "documentacao"
  | "entrega";

export type ComoFuncionaStep = {
  key: ComoFuncionaStepKey;
  id: string;
  title: string;
  text: string;
};

export const COMO_FUNCIONA_PATH = "/como-funciona";

export const COMO_FUNCIONA_HOWTO_NAME = `Comprar na ${site.name}, passo a passo`;

export const COMO_FUNCIONA_HOWTO_DESCRIPTION =
  "Atendemos Linhares, Aracruz e Grande Vitória. Combinamos o atendimento pelo WhatsApp: você escolhe, confere e fecha com segurança.";

/**
 * Fonte única dos passos visíveis em `/como-funciona`: alimenta tanto o HTML
 * (`<ol>`) quanto o JSON-LD `HowTo`, garantindo correspondência fiel.
 */
export const COMO_FUNCIONA_STEPS: readonly ComoFuncionaStep[] = [
  {
    key: "vistoria",
    id: "etapa-1",
    title: "Vistoria e procedência",
    text: "Todo veículo passa por vistoria antes de entrar no estoque. Conferimos histórico, documentação e estado de conservação, para você saber de onde o carro vem.",
  },
  {
    key: "preparacao",
    id: "etapa-2",
    title: "Preparação do carro",
    text: "Revisamos e deixamos o veículo pronto para a entrega: limpeza, itens de segurança e os ajustes necessários.",
  },
  {
    key: "video",
    id: "etapa-3",
    title: "Vídeo detalhado e atendimento no WhatsApp",
    text: "Você escolhe o carro no site e pede o vídeo detalhado no WhatsApp. Se quiser, já alinhamos financiamento em até 60x ou avaliação de troca na mesma conversa.",
  },
  {
    key: "documentacao",
    id: "etapa-4",
    title: "Documentação para transferência",
    text: "Deixamos a documentação preparada para a transferência, com orientação em cada etapa, sem burocracia desnecessária.",
  },
  {
    key: "entrega",
    id: "etapa-5",
    title: "Entrega combinada",
    text: "Combinamos com você a forma e a data da entrega. Dúvidas depois da compra? Falamos pelo mesmo WhatsApp.",
  },
] as const;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeAnchor(id?: string): string | undefined {
  const cleaned = (id ?? "").trim().replace(/^#+/, "");
  return /^[a-z0-9][a-z0-9_-]*$/i.test(cleaned) ? cleaned : undefined;
}

/**
 * JSON-LD `HowTo` fiel aos passos já visíveis na página.
 * Retorna `null` se não houver título ou passos válidos.
 */
export function howToJsonLd(input: HowToJsonLdInput): HowToJsonLd | null {
  const name = collapseWhitespace(input.name);
  const description = collapseWhitespace(input.description);
  if (!name) return null;

  const canonicalPath = pageCanonicalPath(input.path);
  const url = absoluteUrl(canonicalPath);

  const steps: HowToStepJsonLd[] = [];
  for (const rawStep of input.steps) {
    const stepName = collapseWhitespace(rawStep.name);
    const stepText = collapseWhitespace(rawStep.text);
    if (!stepName || !stepText) continue;
    const anchor = normalizeAnchor(rawStep.id);
    steps.push({
      "@type": "HowToStep",
      position: steps.length + 1,
      name: stepName,
      text: stepText,
      ...(anchor ? { url: `${url}#${anchor}` } : {}),
    });
  }

  if (steps.length === 0) return null;

  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "@id": absoluteUrl(`${canonicalPath}#como-funciona`),
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    isPartOf: {
      "@id": absoluteUrl("/#website"),
    },
    name,
    description,
    url,
    inLanguage: "pt-BR",
    step: steps,
  };
}

/** JSON-LD `HowTo` da página `/como-funciona`, derivado dos passos visíveis. */
export function comoFuncionaHowToJsonLd(): HowToJsonLd {
  const data = howToJsonLd({
    name: COMO_FUNCIONA_HOWTO_NAME,
    description: COMO_FUNCIONA_HOWTO_DESCRIPTION,
    path: COMO_FUNCIONA_PATH,
    steps: COMO_FUNCIONA_STEPS.map((step) => ({
      id: step.id,
      name: step.title,
      text: step.text,
    })),
  });
  if (!data) {
    throw new Error("COMO_FUNCIONA_STEPS deve conter passos válidos para HowTo");
  }
  return data;
}
