import { findVehicleSpec, specMaxCv, specCityKmL } from "./chat-specs";
import { vehiclePath } from "./vehicle-slug";
import { parseBodyStyleFilter } from "./chat-prompt";
import { cleanChatAccessoriesForProse, parseTransmissionFilter } from "./chat-stock";
import type { ChatVehicleRecord } from "./chat-stock";

export function chatCriteria(message: string) {
  const text = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return {
    power: /\b(fortes?|potentes?|potencia)\b/.test(text),
    economy: /economi|gast[ae] pouco|gast[ae] menos|consum[ae] pouco|consum[ae] menos/.test(text),
    space: /espacos|familia|porta.malas/.test(text),
    cheap: /barat|em conta|menor preco/.test(text),
    automatic: /automatic|cvt/.test(text),
    manual: /\bmanua(?:l|is)\b/.test(text),
  };
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hash = (text: string) => [...text].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);

/** Dois por padrão; listas e filtros simples podem apresentar três unidades. */
export function chatPickLimit(message: string) {
  const text = fold(message);
  if (/\b(opc(?:ao|oes)|lista|alguns|uns|tres|3)\b/.test(text)) return 3;
  const criteria = chatCriteria(message);
  if (criteria.power || criteria.economy || criteria.space || criteria.cheap) return 2;
  if (/\b(entregador|entregas?|motoboy|ifood|primeir[oa]|mulher|esposa|namorada|m[aã]e|filh[ao]|dirigir)\b/.test(text)) return 2;
  return /automatic|manual|cvt|\bsuvs?\b|sedans?|sed[aã]s?|hatch(?:es)?|picapes?|peruas?|motos?|ate\s+(?:r\$\s*)?\d|\d+\s*(?:mil|k)\b/.test(text) ? 3 : 2;
}

export function chatBlockName(v: ChatVehicleRecord) {
  const model = v.model.replace(/\s+/g, " ").trim();
  const name = fold(model).startsWith(fold(v.brand)) ? model : `${v.brand} ${model}`;
  const label = `${name} ${v.yearModel}`;
  if (label.length <= 40) return label;
  const compact = `${model} ${v.yearModel}`;
  return compact.length <= 40 ? compact : `${model.slice(0, 33).trimEnd()}… ${v.yearModel}`;
}

/** Prioriza opcionais distintivos (que não aparecem nos outros carros mostrados) e de maior valor percebido. */
const DISTINCTIVE_ACCESSORY_PRIORITY: Array<[RegExp, number]> = [
  [/teto solar|panor[aâ]mic/i, 10],
  [/bancos?\s+(?:de\s+|em\s+)?couro/i, 9],
  [/chave presencial|keyless|start.?stop|partida.*bot[aã]o/i, 8],
  [/ar.*digital|dual.?zone/i, 8],
  [/piloto autom[aá]tico|cruise|controle de cruzeiro/i, 8],
  [/c[aâ]mera de r[eé]|camera de re/i, 7],
  [/multim[ií]dia|carplay|android auto|mylink|uconnect|media nav|sync/i, 7],
  [/sensor.*estacionamento|sensor de r[eé]/i, 6],
  [/controle de estabilidade|esp\b/i, 6],
  [/controle de tra[cç][aã]o/i, 6],
  [/airbag/i, 5],
  [/freios?\s*abs|\babs\b/i, 5],
  [/roda.*liga|liga leve/i, 5],
  [/dire[cç][aã]o el[eé]trica/i, 4],
  [/ar[- ]condicionado/i, 3],
  [/vidros?\s*el[eé]tricos?/i, 2],
  [/travas?\s*el[eé]tricas?/i, 2],
  [/dire[cç][aã]o hidr[aá]ulica/i, 1],
];

function accessoryScore(item: string): number {
  for (const [pattern, score] of DISTINCTIVE_ACCESSORY_PRIORITY) {
    if (pattern.test(item)) return score;
  }
  return 2;
}

function shortAccessoryName(item: string): string {
  const t = fold(item);
  if (/teto solar|panoramic/.test(t)) return "teto solar";
  if (/bancos?\s+(?:de\s+|em\s+)?couro/.test(t)) return "bancos de couro";
  if (/chave presencial|keyless/.test(t)) return "chave presencial";
  if (/ar.?condicionado digital|ar digital|dual.?zone/.test(t)) return "ar digital";
  if (/piloto automatico|cruise|cruzeiro/.test(t)) return "piloto automático";
  if (/camera de re/.test(t)) return "câmera de ré";
  if (/multimidia|carplay|android auto|mylink|uconnect|media nav|sync/.test(t)) return "multimídia";
  if (/sensor.*estacionamento|sensor de re/.test(t)) return "sensor de estacionamento";
  if (/controle de estabilidade|\besp\b/.test(t)) return "controle de estabilidade";
  if (/controle de tracao/.test(t)) return "controle de tração";
  if (/direcao eletrica/.test(t)) return "direção elétrica";
  if (/direcao hidraulica/.test(t)) return "direção hidráulica";
  if (/ar.?condicionado/.test(t)) return "ar-condicionado";
  if (/\babs\b/.test(t)) return "freios ABS";
  if (/airbag/.test(t)) return "airbags";
  if (/liga leve/.test(t)) return "rodas de liga leve";
  if (/partida eletrica/.test(t)) return "partida elétrica";
  return item
    .replace(/\([^)]*\)/g, "")
    .replace(/\([^)]*$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function pickDistinctiveAccessories(v: ChatVehicleRecord, others: ChatVehicleRecord[], limit = 2): string[] {
  const own = cleanChatAccessoriesForProse(v.accessories ?? [], 12);
  if (own.length === 0) return [];
  const otherKeys = new Set(
    others.flatMap(other => cleanChatAccessoriesForProse(other.accessories ?? [], 12).map(fold)),
  );
  const sorted = [...own].sort((a, b) => {
    const aUnique = otherKeys.has(fold(a)) ? 0 : 1;
    const bUnique = otherKeys.has(fold(b)) ? 0 : 1;
    if (aUnique !== bUnique) return bUnique - aUnique;
    return accessoryScore(b) - accessoryScore(a);
  });
  const picked: string[] = [];
  const seenNames = new Set<string>();
  for (const raw of sorted) {
    const label = shortAccessoryName(raw);
    if (seenNames.has(fold(label))) continue;
    seenNames.add(fold(label));
    picked.push(label);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** Frases naturais de vendedor comparando as opções mostradas, sem repetir ano, km ou preço do card. */
export function formatChatCarBlocks(picks: ChatVehicleRecord[], message: string) {
  const criteria = chatCriteria(message);
  const used = new Map<string, Set<number>>();
  let consumptionUsed = false;
  const choose = (v: ChatVehicleRecord, key: string, templates: string[]) => {
    const taken = used.get(key) ?? new Set<number>();
    let index = hash(v.id + key) % templates.length;
    while (taken.has(index) && taken.size < templates.length) index = (index + 1) % templates.length;
    taken.add(index); used.set(key, taken);
    return templates[index]!;
  };
  const body = parseBodyStyleFilter(message);
  const bodyLabel = body ? { suv: "SUVs", sedan: "sedãs", hatch: "hatches", pickup: "picapes", wagon: "peruas" }[body] : null;
  const isMoto = picks.length > 0 && (picks.every(v => v.category === "moto") || /\bmotos?\b/.test(fold(message)));
  const isFeminine = isMoto || body === "pickup" || body === "wagon";
  const isAutoTx = (transmission?: string) => Boolean(transmission && /autom|cvt/i.test(transmission) && !/semi/i.test(transmission));
  const allAuto = picks.length >= 2 && picks.every(v => isAutoTx(v.transmission));
  const allManual = picks.length >= 2 && picks.every(v => /manual/i.test(v.transmission) && !isAutoTx(v.transmission));
  const groupNoun = bodyLabel
    ? isFeminine
      ? `destas ${bodyLabel}`
      : `destes ${bodyLabel}`
    : isMoto
      ? "destas motos"
      : "destas opções";
  const subjectWord = isFeminine ? "a" : "o";
  const thisWord = isFeminine ? "esta" : "este";
  const minPrice = Math.min(...picks.map(v => v.price));
  const maxYear = Math.max(...picks.map(v => v.yearModel));
  const minKm = Math.min(...picks.map(v => v.km));
  const uniqueCheapest = picks.length >= 2 && picks.filter(p => p.price === minPrice).length === 1;
  const uniqueNewest = picks.length >= 2 && picks.filter(p => p.yearModel === maxYear).length === 1;
  const uniqueLowestKm = picks.length >= 2 && picks.filter(p => p.km === minKm).length === 1;
  const autoCount = picks.filter(p => isAutoTx(p.transmission)).length;
  const manualCount = picks.filter(p => /manual/i.test(p.transmission) && !isAutoTx(p.transmission)).length;
  // Só declara líder de porta-malas ou consumo quando TODOS os carros mostrados têm esse dado.
  const trunkValues = picks
    .map(p => ({ id: p.id, n: findVehicleSpec(p)?.portaMalas }))
    .filter((x): x is { id: string; n: number } => x.n != null);
  const maxTrunk = picks.length >= 2 && trunkValues.length === picks.length
    ? Math.max(...trunkValues.map(x => x.n))
    : null;
  const kmlValues = picks
    .map(p => {
      const spec = findVehicleSpec(p);
      return { id: p.id, n: spec ? specCityKmL(spec) : null };
    })
    .filter((x): x is { id: string; n: number } => x.n != null);
  const maxKml = picks.length >= 2 && kmlValues.length === picks.length
    ? Math.max(...kmlValues.map(x => x.n))
    : null;

  const lines = picks.map(v => {
    const others = picks.filter(other => other.id !== v.id);
    const spec = findVehicleSpec(v);
    const isAuto = isAutoTx(v.transmission);
    const isManual = /manual/i.test(v.transmission) && !isAuto;
    const isCheapest = uniqueCheapest && v.price === minPrice;
    const isNewest = uniqueNewest && v.yearModel === maxYear;
    const isLowestKm = uniqueLowestKm && v.km === minKm;
    const distinctiveItems = pickDistinctiveAccessories(v, others, 2);
    const itemsPhrase = distinctiveItems.length === 2
      ? `${distinctiveItems[0]} e ${distinctiveItems[1]}`
      : distinctiveItems[0] ?? "";

    const traits: string[] = [];
    if (isCheapest) traits.push(`mais em conta`);
    if (isLowestKm) traits.push(`menos rodad${subjectWord}`);
    if (isNewest && traits.length === 0) traits.push(`mais nov${subjectWord}`);

    let prose = "";

    // 1. Critérios explícitos de pesquisa (economia, potência, espaço, motor)
    const criteriaParts: string[] = [];
    if (criteria.economy && spec) {
      const kml = specCityKmL(spec);
      if (kml != null) {
        const amount = `${spec.aprox ? "cerca de " : ""}${kml.toLocaleString("pt-BR")}`;
        const leadsEconomy = maxKml != null && kml === maxKml && kmlValues.filter(x => x.n === maxKml).length === 1;
        criteriaParts.push(
          leadsEconomy
            ? `É ${subjectWord} mais econômic${subjectWord} ${groupNoun}, fazendo ${amount} km/l na cidade com gasolina.`
            : choose(v, "economy", [
                `Faz ${amount} km/l na cidade com gasolina, ajudando a segurar o gasto no posto.`,
                `Gasta pouco no dia a dia: ${amount} km/l na cidade com gasolina.`,
              ]),
        );
        consumptionUsed = true;
      }
    }

    if (criteria.power && spec) {
      const motor = spec.motor.match(/\b\d[.,]\d\b/)?.[0]?.replace(".", ",");
      if (motor) {
        const turbo = /turbo|tsi|t-?jet|t-?gdi/i.test(spec.motor) ? " turbo" : "";
        const cv = specMaxCv(spec);
        criteriaParts.push(
          /\b1[.,]0\b/.test(spec.motor) || cv < 90
            ? `Com motor ${motor}${turbo}, responde leve no uso do dia a dia.`
            : `Tem motor ${motor}${turbo}, com mais fôlego nas retomadas e na estrada.`,
        );
      }
    }

    if (criteria.space) {
      const n = spec?.portaMalas;
      if (n != null) {
        const leadsTrunk = maxTrunk != null && n === maxTrunk && trunkValues.filter(x => x.n === maxTrunk).length === 1;
        criteriaParts.push(
          leadsTrunk
            ? choose(v, "space-lead", [
                `Tem o maior porta-malas ${groupNoun}, com ${n} litros para bagagens e compras.`,
                `Lidera no espaço com ${n} litros de porta-malas para levar tudo.`,
                `Porta-malas mais amplo ${groupNoun}: são ${n} litros de espaço.`,
              ])
            : choose(v, "space", [
                `Entrega ${n} litros de porta-malas para levar a família com folga.`,
                `São ${n} litros de porta-malas para organizar a bagagem.`,
                `Oferece ${n} litros de porta-malas no uso com a família.`,
              ]),
        );
      } else if ((v.doors ?? 0) >= 4) {
        criteriaParts.push(`As ${v.doors} portas facilitam o embarque no dia a dia com a família.`);
      }
    }

    if (criteriaParts.length > 0) {
      prose = criteriaParts.slice(0, 2).join(" ");
    }

    if (!prose && /turbo|\bmotor\b|\b1[.,]0\b|\bcarro mil\b/.test(fold(message))) {
      const registeredMotor = `${v.engine ?? ""} ${v.version ?? ""}`;
      const displacement = registeredMotor.match(/\b\d[.,]\d\b/)?.[0]?.replace(".", ",");
      const turbo = /turbo|tsi|\btb\b|tgdi|t-gdi|t200|t270|tfsi|thp|t-jet|ecoboost/i.test(registeredMotor);
      if (displacement || turbo) {
        const motorLabel = `motor${displacement ? ` ${displacement}` : ""}${turbo ? " turbo" : ""}`;
        prose = `Vem com ${motorLabel}${itemsPhrase ? ` e traz ${itemsPhrase}` : ""}.`;
      }
    }

    // 2. Comparação natural de vendedor (uma frase corrida, sem repetir "automático" se todos forem)
    if (!prose) {
      const mentionGear =
        (isAuto && !allAuto && picks.length >= 2 && autoCount === 1) ||
        (isManual && !allManual && picks.length >= 2 && manualCount === 1);

      if (isCheapest && isLowestKm) {
        const base = `É ${subjectWord} mais em conta e ${subjectWord} menos rodad${subjectWord} ${groupNoun}`;
        if (mentionGear && isAuto) prose = `${base}, e ainda é automático.`;
        else if (itemsPhrase) prose = `${base}, com ${itemsPhrase}.`;
        else prose = `${base}.`;
      } else if (isNewest) {
        const label = bodyLabel ? (isFeminine ? `uma ${bodyLabel.slice(0, -1)}` : `um ${bodyLabel.slice(0, -1)}`) : (isMoto ? "uma moto" : "um modelo");
        if (itemsPhrase) {
          prose = `Se você prefere ${label} mais nov${subjectWord}, ${thisWord} vem com ${itemsPhrase}.`;
        } else if (mentionGear && isAuto) {
          prose = `É ${subjectWord} mais nov${subjectWord} ${groupNoun}, e ainda facilita o trânsito com câmbio automático.`;
        } else {
          prose = `É ${subjectWord} mais nov${subjectWord} ${groupNoun}${isCheapest ? ` e também ${subjectWord} mais em conta` : ""}.`;
        }
      } else if (isLowestKm) {
        const base = `É ${subjectWord} menos rodad${subjectWord} ${groupNoun}`;
        if (itemsPhrase) prose = `${base}, e traz ${itemsPhrase}.`;
        else if (mentionGear && isAuto) prose = `${base}, além de ser automático.`;
        else prose = `${base}.`;
      } else if (isCheapest) {
        const base = `É ${subjectWord} mais em conta ${groupNoun}`;
        if (itemsPhrase) prose = `${base}, e ainda vem com ${itemsPhrase}.`;
        else if (mentionGear && isAuto) prose = `${base}, e já é automático.`;
        else prose = `${base}.`;
      } else if (mentionGear && isAuto) {
        prose = `É ${subjectWord} únic${subjectWord} automátic${subjectWord} ${groupNoun}${itemsPhrase ? `, com ${itemsPhrase}` : ""}.`;
      } else if (mentionGear && isManual) {
        prose = `É ${subjectWord} únic${subjectWord} manual ${groupNoun}, para quem prefere controle direto das trocas.`;
      } else if (itemsPhrase) {
        prose = choose(v, "items-only", [
          `Se destaca por trazer ${itemsPhrase}.`,
          `Vem bem equipad${subjectWord} com ${itemsPhrase}.`,
        ]);
      } else if (v.fuel) {
        prose = `Roda com ${v.fuel.toLowerCase()}, prático no abastecimento do dia a dia.`;
      } else if (v.color) {
        prose = `Na cor ${v.color.toLowerCase()}, boa opção para o uso diário.`;
      } else if (isAuto && !allAuto) {
        prose = `Traz câmbio automático para encarar o trânsito com mais leveza.`;
      } else {
        prose = `Boa opção para o uso diário.`;
      }
    } else if (itemsPhrase && !fold(prose).includes(fold(distinctiveItems[0]!)) && prose.length < 130) {
      // Complementa critério explícito (ex.: porta-malas/economia) com um diferencial real, sem repetir.
      const extra = ` Também traz ${itemsPhrase}.`;
      if (prose.length + extra.length <= 185) prose += extra;
    }

    return `• **[${chatBlockName(v)}](${vehiclePath(v)})** — ${prose}`;
  });

  const labels = [criteria.power && "mais fôlego", criteria.economy && "economia de combustível", criteria.space && "mais espaço", criteria.cheap && "preço em conta", criteria.automatic && !allAuto && "câmbio automático", criteria.manual && !allManual && "câmbio manual"].filter((label): label is string => Boolean(label));
  const human = labels.length > 1 ? `${labels.slice(0, -1).join(", ")} e ${labels.at(-1)}` : labels[0] ?? "";
  const gear = parseTransmissionFilter(message);
  const showAutoInIntro = allAuto || gear === "automatico";
  const showManualInIntro = allManual || gear === "manual";
  const gearLabel = showAutoInIntro
    ? isFeminine ? "automáticas" : "automáticos"
    : showManualInIntro
      ? "manuais"
      : "";
  const kindLabel = isMoto ? "motos" : bodyLabel;

  let intro: string;
  if (kindLabel) {
    intro = picks.length === 1
      ? `Olha o que tenho de ${kindLabel}${gearLabel ? ` ${gearLabel}` : ""} pro seu pedido:`
      : `Separei estes ${kindLabel}${gearLabel ? ` ${gearLabel}` : ""} para você comparar:`;
    if (isFeminine && intro.startsWith("Separei estes")) {
      intro = intro.replace(/^Separei estes/, "Separei estas");
    }
  } else if (picks.length === 1) {
    intro = "Esse aqui combina bem com o que você pediu:";
  } else if (showAutoInIntro) {
    intro = "Separei estes automáticos para você comparar:";
  } else if (showManualInIntro) {
    intro = "Separei estes manuais para você comparar:";
  } else if (human) {
    intro = `Para quem busca ${human}, separei estas opções:`;
  } else {
    intro = "Separei estas opções para você comparar:";
  }

  const missing = criteria.economy ? picks.filter(v => { const spec = findVehicleSpec(v); return !spec || specCityKmL(spec) == null; }) : [];
  const source = consumptionUsed ? "O consumo é referência do Inmetro e varia conforme o uso." : "";
  const closing = [missing.length ? `Do ${missing.map(v => v.model).join(" e do ")} ainda não tenho o consumo na ficha, mas o consultor confirma no WhatsApp.` : "", source].filter(Boolean).join(" ");
  return `${intro}\n\n${lines.join("\n\n")}${closing ? `\n\n${closing}` : ""}`;
}

/** Cada dimensão pesa igualmente; dado ausente não recebe vantagem. */
export function combinedChatRanking(stock: ChatVehicleRecord[], message: string) {
  const criteria = chatCriteria(message);
  if ([criteria.power, criteria.economy, criteria.space, criteria.cheap].filter(Boolean).length < 2 && !(criteria.automatic && criteria.economy) && !(/\bsuv\b/.test(fold(message)) && criteria.space)) return null;
  const pool = criteria.automatic ? stock.filter(v => /autom|cvt/i.test(v.transmission) && !/semi/i.test(v.transmission)) : stock;
  const dimensions: Array<(v: ChatVehicleRecord) => number | undefined> = [];
  if (criteria.power) dimensions.push(v => { const spec = findVehicleSpec(v); return spec ? specMaxCv(spec) : undefined; });
  if (criteria.economy) dimensions.push(v => { const spec = findVehicleSpec(v); return spec ? specCityKmL(spec) ?? undefined : undefined; });
  if (criteria.space) dimensions.push(v => findVehicleSpec(v)?.portaMalas);
  if (criteria.cheap) dimensions.push(v => -v.price);
  const ranges = dimensions.map(get => {
    const values = pool.map(get).filter((n): n is number => n != null);
    return { min: Math.min(...values), max: Math.max(...values) };
  });
  const score = (v: ChatVehicleRecord) => dimensions.reduce((sum, get, index) => {
    const value = get(v); const { min, max } = ranges[index]!;
    return sum + (value == null ? 0 : max === min ? 1 : (value - min) / (max - min));
  }, 0);
  const ranked = [...pool].sort((a, b) => score(b) - score(a) || a.price - b.price || a.id.localeCompare(b.id));
  const picks = ranked.slice(0, chatPickLimit(message));
  return picks.length ? { picks, candidates: ranked, reply: formatChatCarBlocks(picks, message) } : null;
}
