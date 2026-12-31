export type SuggestionIconKind =
  | "gear"
  | "finance"
  | "price"
  | "suv"
  | "family"
  | "economy"
  | "visit"
  | "video"
  | "trade"
  | "warranty"
  | "whatsapp"
  | "other";

/** Ícone pelo assunto do atalho, não pela posição: a lista muda com o contexto. */
export function suggestionIconKind(text: string): SuggestionIconKind {
  const t = text.toLowerCase();
  if (/autom[aá]tic|c[aâ]mbio/.test(t)) return "gear";
  if (/financ|parcel|prestac/.test(t)) return "finance";
  if (/\bmil\b|preço|r\$/.test(t)) return "price";
  if (/\bsuvs?\b|sed[aã]s?|hatch|picape|carro/.test(t)) return "suv";
  if (/fam[ií]lia|espa[cç]o|porta.?malas/.test(t)) return "family";
  if (/econ[oô]mic|consumo/.test(t)) return "economy";
  if (/visita|agend/.test(t)) return "visit";
  if (/v[ií]deo/.test(t)) return "video";
  if (/troca|usado/.test(t)) return "trade";
  if (/garantia|condi[cç]/.test(t)) return "warranty";
  if (/consultor|avisar|encomendar/.test(t)) return "whatsapp";
  return "other";
}
