import { JsonLd } from "@/components/JsonLd";
import { localBusinessJsonLd } from "@/lib/seo";
import { getGoogleReviews } from "@/lib/site-content";
import { getPublicSite } from "@/lib/site-settings";
import { getPublicStockBrands, getTestimonials } from "@/lib/vehicles";

/**
 * Emite um único bloco JSON-LD `AutoDealer` direto no HTML inicial (sem Suspense).
 * Na home, `includeReviews` inclui apenas depoimentos reais aprovados (nunca seed).
 */
export async function SiteBusinessJsonLd({
  includeReviews = false,
}: {
  includeReviews?: boolean;
}) {
  const [publicSite, google, offeredBrands, testimonials] = await Promise.all([
    getPublicSite(),
    getGoogleReviews(),
    getPublicStockBrands(),
    includeReviews ? getTestimonials(6).catch(() => []) : Promise.resolve([]),
  ]);
  const reviews = includeReviews
    ? testimonials
        .filter((item) => !String(item.id).startsWith("seed-"))
        .map((item) => ({
          name: item.name,
          city: item.city,
          message: item.message,
          rating: item.rating,
        }))
    : undefined;

  return (
    <JsonLd
      data={localBusinessJsonLd(
        publicSite,
        reviews && reviews.length > 0 ? reviews : undefined,
        google,
        offeredBrands,
      )}
    />
  );
}
