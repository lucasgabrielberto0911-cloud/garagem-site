import { getLlmsAvailableVehicles } from "@/lib/llms-data";
import { buildLlmsFullTxt } from "@/lib/llms-txt";
import { getGoogleReviews, getPublishedFaq } from "@/lib/site-content";
import { getPublicSite } from "@/lib/site-settings";

export const revalidate = 3600;

export async function GET() {
  const [siteConfig, google, vehicles, faqs] = await Promise.all([
    getPublicSite(),
    getGoogleReviews(),
    getLlmsAvailableVehicles(),
    getPublishedFaq().catch((error) => {
      console.error("[llms-full.txt] falha ao carregar FAQ:", error);
      return [];
    }),
  ]);

  const body = buildLlmsFullTxt({ siteConfig, google, vehicles, faqs });
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
