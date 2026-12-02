/**
 * Índice leve (slug + nome) das cidades atendidas para uso no cliente.
 *
 * Separado de `src/lib/service-cities.ts` para que o header e o botão flutuante
 * de WhatsApp não arrastem o texto longo das 13 landings (meta, lead, parágrafos,
 * FAQs e passos) para o bundle JS enviado ao navegador em toda página pública.
 *
 * A paridade 1:1 com `SERVICE_CITIES` é garantida por `src/lib/service-city-names.test.ts`.
 */
export const SERVICE_CITY_NAMES = [
  { slug: "aracruz", name: "Aracruz" },
  { slug: "vitoria", name: "Vitória" },
  { slug: "grande-vitoria", name: "Grande Vitória" },
  { slug: "linhares", name: "Linhares" },
  { slug: "serra", name: "Serra" },
  { slug: "vila-velha", name: "Vila Velha" },
  { slug: "guarapari", name: "Guarapari" },
  { slug: "cachoeiro-de-itapemirim", name: "Cachoeiro de Itapemirim" },
  { slug: "colatina", name: "Colatina" },
  { slug: "cariacica", name: "Cariacica" },
  { slug: "viana", name: "Viana" },
  { slug: "sao-mateus", name: "São Mateus" },
  { slug: "sooretama", name: "Sooretama" },
] as const;

export type ServiceCityNameEntry = (typeof SERVICE_CITY_NAMES)[number];

export function serviceCityName(slug: string): string | null {
  return SERVICE_CITY_NAMES.find((city) => city.slug === slug)?.name ?? null;
}
