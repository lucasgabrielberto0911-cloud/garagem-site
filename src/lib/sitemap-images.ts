import { publicVehiclePhotoSrc } from "@/lib/public-photo-url";
import { absoluteUrl } from "@/lib/seo";

/**
 * Uma imagem por ficha: a capa, já na cópia limitada.
 * A galeria segue no HTML da página. Repetir cada foto no sitemap faz o
 * Google pedir de novo a variante de 1280 px.
 *
 * @see https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps
 * @see https://developers.google.com/search/docs/appearance/google-images
 */
export function sitemapVehicleImages(photos: Array<{ url?: string | null }>): string[] {
  for (const photo of photos) {
    const raw = photo.url?.trim();
    if (!raw) continue;
    const src = publicVehiclePhotoSrc(raw);
    if (!src) continue;
    return [absoluteUrl(src)];
  }
  return [];
}
