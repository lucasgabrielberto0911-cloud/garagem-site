export type UnifiedChatSplit = {
  introText: string;
  closingText: string;
  explanationsById: Record<string, string>;
  streamingCarBlocks: boolean;
};

const FULL_CAR_LINE =
  /^•\s+(?:\*\*)?\[[^\]]+\]\((\/estoque\/[^)\s]+)\)(?:\*\*)?\s+[—–-]\s+(.+)$/;

const PARTIAL_CAR_LINE = /^•\s+(?:\*\*)?\[/;

/**
 * Separa introdução, explicações por veículo e fechamento para renderizar
 * cada carro em um único card unificado sem duplicar a lista de texto.
 */
export function splitReplyForVehicleCards(
  text: string,
  vehicles: ReadonlyArray<{ id: string; href: string }>,
): UnifiedChatSplit {
  if (!text.trim()) {
    return {
      introText: "",
      closingText: "",
      explanationsById: {},
      streamingCarBlocks: false,
    };
  }

  const lines = text.split("\n");

  // Durante o streaming ainda não há `vehicles[]`; oculta bullets parciais de carro
  // para evitar piscar texto bruto que vira card logo após o evento `done`.
  if (vehicles.length === 0) {
    const firstPartial = lines.findIndex((line) =>
      PARTIAL_CAR_LINE.test(line.trim()),
    );
    if (firstPartial === -1) {
      return {
        introText: text,
        closingText: "",
        explanationsById: {},
        streamingCarBlocks: false,
      };
    }
    return {
      introText: lines.slice(0, firstPartial).join("\n").trim(),
      closingText: "",
      explanationsById: {},
      streamingCarBlocks: true,
    };
  }

  const introLines: string[] = [];
  const closingLines: string[] = [];
  const matches: Array<{ raw: string; href: string; prose: string }> = [];
  let sawCarBlock = false;
  let passedCarBlocks = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed === "•") continue;
    const match = trimmed.match(FULL_CAR_LINE);
    if (match && !passedCarBlocks) {
      sawCarBlock = true;
      matches.push({ raw: trimmed, href: match[1]!, prose: match[2]!.trim() });
      continue;
    }
    if (sawCarBlock) {
      passedCarBlocks = true;
      closingLines.push(trimmed);
    } else {
      introLines.push(trimmed);
    }
  }

  if (!sawCarBlock) {
    return {
      introText: text,
      closingText: "",
      explanationsById: {},
      streamingCarBlocks: false,
    };
  }

  const explanationsById: Record<string, string> = {};
  const normalizeHref = (href: string) => href.trim().replace(/\/+$/, "").toLowerCase();
  const byHref = new Map<string, string>();
  for (const vehicle of vehicles) {
    byHref.set(normalizeHref(vehicle.href), vehicle.id);
  }

  const unmatched: Array<{ raw: string; href: string; prose: string }> = [];
  for (const item of matches) {
    const id = byHref.get(normalizeHref(item.href));
    if (id) {
      if (!(id in explanationsById)) {
        explanationsById[id] = item.prose;
      } else if (item.prose && !explanationsById[id]!.includes(item.prose)) {
        explanationsById[id] = `${explanationsById[id]} ${item.prose}`;
      }
    } else {
      unmatched.push(item);
    }
  }

  // Nunca associa explicação por posição: se alguma linha não casar pela URL do
  // veículo, preserva como texto solto para não atribuir dados ao carro errado.
  if (Object.keys(explanationsById).length === 0) {
    return {
      introText: text,
      closingText: "",
      explanationsById: {},
      streamingCarBlocks: false,
    };
  }

  const unmatchedLines = unmatched.map((item) => item.raw);
  return {
    introText: introLines.join("\n\n").trim(),
    closingText: [...unmatchedLines, ...closingLines].join("\n\n").trim(),
    explanationsById,
    streamingCarBlocks: false,
  };
}
