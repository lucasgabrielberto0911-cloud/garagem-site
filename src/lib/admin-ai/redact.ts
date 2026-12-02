function normalizeWord(word: string): string {
  return word
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const NAME_CONNECTORS = new Set(["da", "de", "do", "dos", "das"]);

const SEARCH_INTENT_VERBS = new Set([
  "quer",
  "quero",
  "procura",
  "procuro",
  "busca",
  "busco",
  "precisa",
  "preciso",
  "perguntou",
  "pediu",
  "disse",
  "falou",
  "chamou",
  "mandou",
  "gostaria",
  "deseja",
  "tem",
  "esta",
  "ta",
  "vai",
  "pode",
  "interessado",
  "interessada",
  "solicitou",
  "enviou",
  "gosta",
  "olha",
  "olhou",
  "viu",
  "ver",
  "cotar",
  "avaliar",
  "financiar",
  "comprar",
  "trocar",
]);

const COMMON_BR_FIRST_NAMES = new Set([
  "adriano", "alan", "alessandra", "alex", "alexandre", "alice", "aline",
  "amanda", "ana", "anderson", "andre", "andrea", "andreia", "angelica",
  "antonio", "antonella", "aparecida", "arthur", "artur", "augusto",
  "barbara", "beatriz", "bernardo", "bianca", "breno", "bruna", "bruno",
  "caio", "camila", "carla", "carlos", "carolina", "caroline", "catarina",
  "cecilia", "cesar", "cintia", "claudia", "claudio", "conceicao",
  "cristiano", "cristina", "daniel", "daniela", "danilo", "davi", "david",
  "dayane", "debora", "denise", "diego", "douglas", "edna", "edson",
  "eduardo", "elaine", "eliana", "elias", "elisa", "elisangela", "elson",
  "emerson", "enzo", "eric", "erick", "erika", "ester", "esther",
  "evandro", "everton", "fabiana", "fabiano", "fabio", "fabricio",
  "fatima", "felipe", "fernanda", "fernando", "flavia", "flavio",
  "francisco", "gabriel", "gabriela", "giovana", "giovanna", "gisele",
  "graziela", "guilherme", "gustavo", "heitor", "helena", "henrique",
  "igor", "ingrid", "irene", "isabela", "isabella", "ivan", "ivone",
  "janaina", "jaqueline", "jean", "jeferson", "jefferson", "jessica",
  "joana", "joao", "jonas", "jonathan", "jorge", "jose", "josefa",
  "julia", "juliana", "julio", "kaio", "karen", "karina", "katia", "kaua",
  "kelly", "kevin", "larissa", "laura", "leandro", "leonardo", "leticia",
  "lidia", "lilian", "liliane", "liz", "lorena", "lorenzo", "lourdes",
  "luan", "luana", "lucas", "lucia", "luciana", "luciano", "luis",
  "luisa", "luiz", "luiza", "maicon", "maite", "manoel", "manuel",
  "manuela", "marcelo", "marcia", "marcos", "maria", "mariana",
  "marilene", "marina", "marlene", "marta", "mateus", "matheus",
  "mauricio", "mauro", "mayara", "michele", "miguel", "milena", "miriam",
  "monica", "murilo", "nadia", "natalia", "natasha", "nathan", "neide",
  "nelson", "neuza", "nicolas", "nicole", "nilza", "noemi", "olivia",
  "otavio", "paloma", "pamela", "patricia", "patrick", "paula", "paulo",
  "pedro", "poliana", "priscila", "rafael", "rafaela", "raissa", "raquel",
  "rayssa", "rebeca", "regina", "renan", "renata", "renato", "ricardo",
  "rita", "roberta", "roberto", "rodrigo", "rogerio", "ronaldo", "rosana",
  "rosangela", "rose", "roseli", "sabrina", "samuel", "sandra", "sandro",
  "sara", "sarah", "saulo", "selma", "sergio", "sheila", "shirley",
  "sidnei", "silvia", "silvio", "simone", "sofia", "solange", "sonia",
  "sophia", "suelen", "sueli", "tales", "tamires", "tatiana", "tatiane",
  "teresa", "tereza", "thais", "theo", "thiago", "tiago", "valdir",
  "valentina", "valeria", "vanderlei", "vanessa", "vera", "veronica",
  "victor", "vilma", "vinicius", "vitor", "viviane", "wagner", "wallace",
  "wanderson", "wellington", "wesley", "william", "wilson", "yasmin",
  "yuri", "zilda",
]);

const COMMON_BR_SURNAMES = new Set([
  "aguiar", "albuquerque", "almeida", "alves", "amaral", "andrade",
  "antunes", "araujo", "assuncao", "azevedo", "barbosa", "barreto",
  "barros", "bastos", "batista", "berto", "bezerra", "boaventura",
  "borges", "botelho", "braga", "brandao", "brito", "bueno", "cabral",
  "caetano", "caires", "caldas", "camargo", "campos", "cardoso",
  "carvalho", "castro", "cavalcante", "cavalcanti", "chagas", "coelho",
  "cordeiro", "correa", "correia", "costa", "coutinho", "cunha", "dantas",
  "dias", "dorneles", "duarte", "dutra", "esteves", "fagundes", "falcao",
  "faria", "farias", "fernandes", "ferraz", "ferreira", "fialho",
  "figueiredo", "filho", "fonseca", "fontes", "franca", "freitas",
  "furtado", "gadelha", "galvao", "gama", "garcia", "godoi", "godoy",
  "gomes", "goncalves", "gouveia", "guedes", "guimaraes", "henriques",
  "jardim", "junior", "lacerda", "leal", "lemos", "lima", "lobo", "lopes",
  "lourenco", "macedo", "machado", "magalhaes", "maia", "malheiros",
  "marinho", "marques", "martins", "matos", "mattos", "medeiros",
  "medina", "meireles", "mello", "melo", "mendes", "menezes", "mesquita",
  "milhomem", "miranda", "monteiro", "moraes", "morais", "moreira",
  "mota", "motta", "moura", "muniz", "nascimento", "navarro", "neto",
  "netto", "neves", "nogueira", "novaes", "nunes", "oliveira", "pacheco",
  "padilha", "paes", "paiva", "paixao", "palhares", "parente", "passos",
  "pedrosa", "peixoto", "penha", "pereira", "pimentel", "pinheiro",
  "pinto", "pontes", "porto", "prado", "proenca", "queiroz", "quintana",
  "ramalho", "ramos", "rangel", "reis", "resende", "rezende", "ribeiro",
  "rocha", "rodrigues", "romero", "salazar", "sales", "salgado", "salles",
  "sampaio", "santana", "santiago", "santos", "saraiva", "schmidt",
  "seabra", "senna", "silva", "silveira", "simoes", "siqueira", "soares",
  "sobral", "sobrinho", "sousa", "souza", "tavares", "teixeira", "teles",
  "telles", "toledo", "torres", "trindade", "uchoa", "valadares",
  "valente", "vargas", "vasconcelos", "veloso", "ventura", "veras",
  "vieira", "vilela", "villela", "xavier", "zanetti",
]);

/**
 * Palavras automotivas, de anúncio e termos comuns em português que nunca devem
 * ser tratados como nome próprio de cliente na sanitização de busca pública.
 */
const NON_NAME_SEARCH_ALLOWLIST = new Set([
  // Marcas de carros e motos
  "audi", "bajaj", "bmw", "byd", "caoa", "chery", "chevrolet", "citroen",
  "dafra", "dodge", "ducati", "enfield", "fiat", "ford", "gwm", "haojue",
  "harley", "honda", "hyundai", "iveco", "jac", "jaguar", "jeep",
  "kawasaki", "kia", "land", "lexus", "lifan", "mercedes", "mini",
  "mitsubishi", "nissan", "peugeot", "porsche", "ram", "renault", "rover",
  "royal", "shineray", "subaru", "suzuki", "toyota", "triumph", "troller",
  "volkswagen", "volvo", "vw", "yamaha",
  // Modelos comuns
  "accord", "aircross", "amarok", "argo", "arrizo", "astra", "asx",
  "azera", "bandeirante", "basalt", "biz", "boxster", "bravo", "bronco",
  "bros", "burgman", "cactus", "camry", "captur", "carnival", "cayenne",
  "celer", "celta", "cerato", "chopper", "city", "civic", "classe",
  "classic", "clio", "cobalt", "commander", "compass", "cooper", "corolla",
  "corsa", "countryman", "creta", "cronos", "cross", "crosser", "cruze",
  "defender", "discovery", "doblo", "dolphin", "dominar", "ducato",
  "duster", "eclipse", "ecosport", "edge", "elantra", "etios", "evoque",
  "expert", "factor", "fastback", "fazer", "fe", "fiesta", "fiorino",
  "fit", "fluence", "fluo", "focus", "forester", "fox", "frontier",
  "fusca", "fusion", "gol", "golf", "grand", "haval", "hayabusa", "hb",
  "hilux", "himalayan", "hrv", "hunter", "idea", "interceptor", "ix",
  "jetta", "jimny", "jumper", "ka", "kardian", "kicks", "king", "kona",
  "kwid", "lancer", "lander", "linea", "livina", "logan", "macan",
  "march", "master", "maverick", "megane", "meriva", "meteor", "mobi",
  "montana", "mustang", "neo", "ninja", "niro", "nivus", "nmax", "onix",
  "ora", "oroch", "outlander", "pajero", "palisade", "palio", "panamera",
  "partner", "passat", "pcx", "picanto", "picasso", "poer", "polo",
  "prisma", "prius", "pulse", "punto", "rampage", "range", "ranger",
  "rav", "renegade", "sahara", "sandero", "santa", "saveiro", "scrambler",
  "seal", "seltos", "sentra", "serie", "shark", "siena", "sonata", "song",
  "sorento", "soul", "spacefox", "spin", "sportage", "strada", "street",
  "symbol", "tank", "taos", "tenere", "territory", "tiger", "tiggo",
  "tiguan", "tiida", "titan", "titano", "toro", "tracker", "triton",
  "tucson", "uno", "up", "velar", "veloster", "versa", "versys", "virtus",
  "vitara", "voyage", "vulcan", "wrv", "xmax", "yaris", "yuan", "zafira",
  "zrv",
  // Versões / acabamentos / pacotes
  "active", "advance", "adventure", "allure", "altis", "ambition",
  "attractive", "audace", "authentic", "avantgarde", "black", "blue",
  "cabine", "comfort", "comfortline", "connect", "crossway", "diamond",
  "drive", "dupla", "dynamic", "edition", "elegance", "elite", "endurance",
  "essence", "evolution", "exclusive", "executive", "exl", "extreme",
  "feel", "first", "freedom", "freestyle", "full", "gl", "gli", "gls",
  "griffe", "gt", "high", "highline", "iconic", "impetus", "intense",
  "intouch", "laureate", "life", "like", "limited", "live", "longitude",
  "lounge", "lt", "ltz", "lx", "lxs", "midnight", "mille", "msi",
  "outsider", "overland", "pack", "platinum", "play", "plus", "premier",
  "premiere", "prestige", "pro", "ranch", "rebel", "rs", "sdrive", "se",
  "sel", "sense", "shine", "signature", "sl", "sle", "slt", "special",
  "sport", "sportline", "sr", "srv", "srx", "std", "stepway", "storm",
  "style", "tech", "titanium", "top", "touring", "track", "trailhawk",
  "trekking", "trend", "trendline", "tsi", "turbo", "ultimate", "ultra",
  "urban", "vision", "volcano", "way", "working", "xdrive", "xei", "xle",
  "xls", "xlt", "xre", "zen",
  // Categorias, câmbio, combustível, cores, itens e termos de anúncio
  "abs", "aceita", "aceito", "airbag", "airbags", "alarme", "alcool",
  "amarela", "amarelo", "android", "ano", "apple", "aprovado", "ar",
  "aspirado", "ate", "auto", "automatica", "automatico", "azul", "banco",
  "bancos", "bege", "bluetooth", "boa", "bom", "bordo", "branca", "branco",
  "cacamba", "cambio", "camera", "capota", "carplay", "carro", "carros",
  "cautelar", "chave", "cinza", "combustivel", "compacta", "compacto",
  "completa", "completo", "computador", "concessionaria", "condicionado",
  "conservada", "conservado", "controle", "cor", "coupe", "couro", "cupe",
  "cvt", "detalhe", "detalhes", "dia", "diesel", "digital", "direcao",
  "disponivel", "dono", "dourada", "dourado", "eletrica", "eletrico",
  "eletricos", "engate", "entrada", "estabilidade", "estacionamento",
  "estado", "estoque", "etanol", "excelente", "farol", "farois", "favor",
  "financiamento", "flex", "freio", "freios", "furgao", "garagem",
  "garantia", "gasolina", "gnv", "gps", "grafite", "hatch", "hibrido",
  "hidraulica", "isofix", "item", "itens", "km", "laranja", "laudo",
  "led", "leve", "liga", "manual", "maritima", "marrom", "mil", "milha",
  "minivan", "modelo", "modelos", "moto", "motor", "motos", "multifuncional",
  "multimidia", "neblina", "noite", "nova", "novo", "oi", "ola", "otima",
  "otimo", "panoramico", "parcela", "parcelas", "perola", "perua",
  "picape", "pickup", "piloto", "porta", "portas", "prata", "preco",
  "presencial", "preta", "preto", "protetor", "rack", "re", "reserva",
  "retrovisor", "retrovisores", "revisada", "revisado", "revisao", "roda",
  "rodas", "sedan", "seminova", "seminovo", "sensor", "sensores", "solar",
  "som", "start", "stop", "suv", "tarde", "teto", "tracao", "trava",
  "travas", "troca", "tudo", "unica", "unico", "usada", "usado", "usb",
  "utilitario", "valor", "van", "veiculo", "veiculos", "verde", "vermelha",
  "vermelho", "vidro", "vidros", "vinho", "volante", "zero",
  // Conectivos / pronomes / saudações / geografia local
  "algum", "alguma", "aquela", "aquele", "as", "aracruz", "bananal",
  "bem", "brasil", "cachoeiro", "cariacica", "colatina", "com", "como",
  "da", "das", "de", "do", "dos", "em", "espirito", "essa", "esse", "esta",
  "este", "guarapari", "jaguare", "linhares", "mais", "mas", "menos",
  "na", "nas", "no", "nos", "onde", "os", "ou", "para", "pela", "pelo",
  "por", "pra", "pro", "quais", "qual", "quanto", "que", "rio", "santo",
  "sao", "se", "sem", "serra", "sobre", "sooretama", "um", "uma", "velha",
  "venecia", "viana", "vila", "vitoria",
]);

function isNameTitleCase(token: string): boolean {
  return /^[A-ZÀ-Ý][a-zà-ÿ]{1,}$/.test(token);
}

function isAllCapsWord(token: string): boolean {
  return /^[A-ZÀ-Ý]{2,}$/.test(token);
}

function isAllowedNonNameWord(token: string): boolean {
  if (/\d/.test(token) || token.includes("-")) return true;
  const norm = normalizeWord(token);
  return NON_NAME_SEARCH_ALLOWLIST.has(norm) || SEARCH_INTENT_VERBS.has(norm);
}

function isConnectorWord(token: string): boolean {
  return token === token.toLowerCase() && NAME_CONNECTORS.has(normalizeWord(token));
}

function stripExplicitNameIntroductions(value: string): string {
  // Remove apresentações explícitas ("meu nome é João Silva", "me chamo Maria", "Sr. Carlos").
  const stripTrailing = (match: string, nameChunk: string, requireCue: boolean): string => {
    const words = nameChunk.trim().split(/\s+/);
    let consumed = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      const norm = normalizeWord(w);
      if (isConnectorWord(w)) {
        const next = words[i + 1];
        if (next && !isAllowedNonNameWord(next)) {
          consumed++;
          continue;
        }
        break;
      }
      if (isAllowedNonNameWord(w)) break;
      if (
        requireCue &&
        consumed === 0 &&
        !isNameTitleCase(w) &&
        !COMMON_BR_FIRST_NAMES.has(norm)
      ) {
        return match;
      }
      consumed++;
    }
    if (consumed === 0) return match;
    const remainder = words.slice(consumed).join(" ");
    return remainder ? ` ${remainder}` : " ";
  };

  return value
    .replace(
      /\b(?:meu\s+nome\s+[eé]|me\s+chamo)\s+([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+){0,4})/gi,
      (m, chunk: string) => stripTrailing(m, chunk, false),
    )
    .replace(
      /\b(?:aqui\s+[eé]|sou|fala)\s+(?:(?:o|a)\s+)?([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+){0,4})/gi,
      (m, chunk: string) => stripTrailing(m, chunk, true),
    )
    .replace(
      /\b(?:sr\.?|sra\.?|dr\.?|dra\.?|seu|dona)\s+([A-ZÀ-Ý][a-zà-ÿ]+(?:\s+(?:(?:da|de|do|dos|das)\s+)?[A-ZÀ-Ý][a-zà-ÿ]+){0,3})/gi,
      (m, chunk: string) => stripTrailing(m, chunk, true),
    );
}

/**
 * Remove nomes próprios típicos de clientes (ex.: "João Silva", "Maria da Silva")
 * preservando marcas, modelos, versões e atributos de veículos.
 */
export function redactPersonNamesForSearch(value: string): string {
  const withoutIntros = stripExplicitNameIntroductions(value);
  const tokens = withoutIntros.match(/[A-Za-zÀ-ÿ0-9-]+|[^A-Za-zÀ-ÿ0-9-]+/g);
  if (!tokens) return withoutIntros;

  const isWord = (tok: string) => /^[A-Za-zÀ-ÿ0-9-]+$/.test(tok);
  const isSpace = (tok: string) => /^\s+$/.test(tok);
  const removed = new Set<number>();

  let pos = 0;
  while (pos < tokens.length) {
    if (!isWord(tokens[pos]!)) {
      pos++;
      continue;
    }

    // Coleta um trecho contíguo de palavras separadas apenas por espaços (sem pontuação no meio).
    const runIndices: number[] = [pos];
    let cursor = pos + 1;
    while (cursor + 1 < tokens.length && isSpace(tokens[cursor]!) && isWord(tokens[cursor + 1]!)) {
      runIndices.push(cursor + 1);
      cursor += 2;
    }

    let i = 0;
    while (i < runIndices.length) {
      const tok = tokens[runIndices[i]!]!;
      const norm = normalizeWord(tok);

      if (isAllowedNonNameWord(tok)) {
        i++;
        continue;
      }

      // 1. Primeiro nome brasileiro conhecido (qualquer capitalização) + sobrenome/segundo nome.
      if (COMMON_BR_FIRST_NAMES.has(norm)) {
        let end = i;
        let nameCount = 1;
        let j = i + 1;
        while (j < runIndices.length && nameCount < 4) {
          const nextTok = tokens[runIndices[j]!]!;
          if (isConnectorWord(nextTok)) {
            if (j + 1 >= runIndices.length) break;
            const afterConn = tokens[runIndices[j + 1]!]!;
            const afterNorm = normalizeWord(afterConn);
            if (
              !isAllowedNonNameWord(afterConn) &&
              (COMMON_BR_SURNAMES.has(afterNorm) ||
                COMMON_BR_FIRST_NAMES.has(afterNorm) ||
                isNameTitleCase(afterConn))
            ) {
              end = j + 1;
              nameCount++;
              j += 2;
              continue;
            }
            break;
          }
          const nextNorm = normalizeWord(nextTok);
          if (
            !isAllowedNonNameWord(nextTok) &&
            (COMMON_BR_SURNAMES.has(nextNorm) ||
              COMMON_BR_FIRST_NAMES.has(nextNorm) ||
              isNameTitleCase(nextTok))
          ) {
            end = j;
            nameCount++;
            j++;
            continue;
          }
          break;
        }

        if (nameCount >= 2) {
          for (let k = i; k <= end; k++) removed.add(runIndices[k]!);
          i = end + 1;
          continue;
        }

        // Primeiro nome isolado seguido de verbo de intenção ("João quer um Kicks") ou após preposição ("para o João").
        const nextWord = i + 1 < runIndices.length ? tokens[runIndices[i + 1]!]! : "";
        const prevWord = i > 0 ? normalizeWord(tokens[runIndices[i - 1]!]!) : "";
        const prevPrevWord = i > 1 ? normalizeWord(tokens[runIndices[i - 2]!]!) : "";
        const followedByIntent = Boolean(nextWord && SEARCH_INTENT_VERBS.has(normalizeWord(nextWord)));
        const precededByTargetPrep =
          ["para", "pro", "pra", "pelo", "pela"].includes(prevWord) ||
          (["o", "a"].includes(prevWord) && ["para", "com"].includes(prevPrevWord));

        if (followedByIntent || precededByTargetPrep) {
          removed.add(runIndices[i]!);
          i++;
          continue;
        }
      }

      // 2. Sequência de 2+ palavras em Title Case (ex.: nomes próprios menos comuns como "Waldemar Mendonça")
      // fora da lista automotiva/anúncio, aceitando conectivos (da/de/do/dos/das) estritamente no meio.
      const isCandidate =
        isNameTitleCase(tok) ||
        (isAllCapsWord(tok) && (COMMON_BR_FIRST_NAMES.has(norm) || COMMON_BR_SURNAMES.has(norm)));
      if (isCandidate) {
        let end = i;
        let nameCount = 1;
        let j = i + 1;
        while (j < runIndices.length && nameCount < 5) {
          const nextTok = tokens[runIndices[j]!]!;
          if (isConnectorWord(nextTok)) {
            if (j + 1 >= runIndices.length) break;
            const afterConn = tokens[runIndices[j + 1]!]!;
            const afterNorm = normalizeWord(afterConn);
            const afterCandidate =
              !isAllowedNonNameWord(afterConn) &&
              (isNameTitleCase(afterConn) ||
                (isAllCapsWord(afterConn) &&
                  (COMMON_BR_FIRST_NAMES.has(afterNorm) || COMMON_BR_SURNAMES.has(afterNorm))));
            if (afterCandidate) {
              end = j + 1;
              nameCount++;
              j += 2;
              continue;
            }
            break;
          }
          const nextNorm = normalizeWord(nextTok);
          const nextCandidate =
            !isAllowedNonNameWord(nextTok) &&
            (isNameTitleCase(nextTok) ||
              (isAllCapsWord(nextTok) &&
                (COMMON_BR_FIRST_NAMES.has(nextNorm) || COMMON_BR_SURNAMES.has(nextNorm))));
          if (nextCandidate) {
            end = j;
            nameCount++;
            j++;
            continue;
          }
          break;
        }

        if (nameCount >= 2) {
          for (let k = i; k <= end; k++) removed.add(runIndices[k]!);
          i = end + 1;
          continue;
        }
      }

      i++;
    }

    pos = cursor;
  }

  return tokens
    .map((tok, idx) => (removed.has(idx) ? " " : tok))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Padrões base compartilhados entre a redação do admin e do chat público. */
export const PII_EMAIL_PATTERN = /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi;
export const PII_PLATE_PATTERN = /\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/gi;
export const PII_CPF_PATTERN = /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g;
export const PII_VIN_PATTERN = /\b[A-HJ-NPR-Z0-9]{17}\b/gi;
export const PII_BR_PHONE_WITH_DDD_PATTERN =
  /(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b\d{2})[\s.-]*9?\d{4}[\s.-]*\d{4}\b/g;
export const PII_BR_PHONE_LOCAL_PATTERN = /\b9?\d{4}[-.\s]\d{4}\b/g;

export function redactPurchaseText(value: string): string {
  return value
    .replace(PII_EMAIL_PATTERN, "[e-mail removido]")
    .replace(/\b(?:nome(?: do cliente)?|cliente|comprador|vendedor|proprietário|proprietaria|proprietária|contato)\s*[:=]\s*[^\n;,]+/gi, "[nome removido]")
    .replace(/\b(?:[Cc]liente|[Cc]omprador|[Vv]endedor|[Pp]ropriet[áa]ri[oa]|[Nn]ome|[Cc]ontato)\s+[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+(?:(?:da|de|do|dos|das)\s+)?[A-ZÀ-Ý][a-zà-ÿ]+)*/g, "[nome removido]")
    .replace(PII_PLATE_PATTERN, "[placa removida]")
    .replace(PII_CPF_PATTERN, "[documento removido]")
    .replace(PII_VIN_PATTERN, "[chassi removido]")
    .replace(PII_BR_PHONE_WITH_DDD_PATTERN, "[telefone removido]")
    .replace(PII_BR_PHONE_LOCAL_PATTERN, "[telefone removido]")
    .replace(/\b(?:renavam|chassi|cpf|telefone|celular|placa)\s*[:=]?\s*[\w.() +\/-]+/gi, "[dado pessoal removido]")
    .replace(/\b\d{8,}\b/g, "[documento removido]");
}
