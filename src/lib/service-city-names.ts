export const SERVICE_CITY_NAMES: Readonly<Record<string, string>> = {
  aracruz: "Aracruz",
  vitoria: "Vitória",
  "grande-vitoria": "Grande Vitória",
  linhares: "Linhares",
  serra: "Serra",
  "vila-velha": "Vila Velha",
  guarapari: "Guarapari",
  "cachoeiro-de-itapemirim": "Cachoeiro de Itapemirim",
  colatina: "Colatina",
  cariacica: "Cariacica",
  viana: "Viana",
  "sao-mateus": "São Mateus",
  sooretama: "Sooretama",
};

export function getServiceCityName(slug: string): string | null {
  const key = slug.trim().toLowerCase();
  if (!key) return null;
  return Object.hasOwn(SERVICE_CITY_NAMES, key) ? SERVICE_CITY_NAMES[key] : null;
}
