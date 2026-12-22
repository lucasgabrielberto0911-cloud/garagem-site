import { buildLlmsTxt } from "@/lib/llms-txt";
import { getGoogleReviews } from "@/lib/site-content";
import { getPublicSite } from "@/lib/site-settings";
import { getStockLandingHistory } from "@/lib/stock-landing-data";
import { stockLandingLinks } from "@/lib/stock-landings";

export const revalidate = 3600;

export async function GET() {
  const [siteConfig, google, history] = await Promise.all([
    getPublicSite(),
    getGoogleReviews(),
    getStockLandingHistory().catch((error) => {
      console.error("[llms.txt] falha ao listar marcas disponíveis:", error);
      return [];
    }),
  ]);

  const brandLinks = stockLandingLinks(
    history.filter((row) => row.status === "disponivel"),
  ).filter((link) => link.path.startsWith("/marca/"));

  const body = buildLlmsTxt({ siteConfig, google, brandLinks });
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
