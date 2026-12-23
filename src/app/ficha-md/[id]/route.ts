import { isPublicVisibleVehicle } from "@/lib/public-stock";
import { absoluteUrl } from "@/lib/seo";
import { getPublicSite } from "@/lib/site-settings";
import { buildVehicleMarkdown } from "@/lib/vehicle-markdown";
import { getVehicleByParam } from "@/lib/vehicles";

export const revalidate = 3600;

const MARKDOWN_HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
} as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const vehicle = await getVehicleByParam(id);

  if (!vehicle || !isPublicVisibleVehicle(vehicle)) {
    return new Response(
      `# Veículo não encontrado\n\nEste anúncio não está disponível. Consulte o estoque atual em ${absoluteUrl("/estoque")}.\n`,
      {
        status: 404,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      },
    );
  }

  const siteConfig = await getPublicSite();
  const body = buildVehicleMarkdown(vehicle, { siteConfig });

  return new Response(body, {
    status: 200,
    headers: MARKDOWN_HEADERS,
  });
}
