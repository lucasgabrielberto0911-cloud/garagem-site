import { getConfiguredIndexNowKey } from "@/lib/indexnow";

export const revalidate = 3600;

export function GET() {
  const key = getConfiguredIndexNowKey();
  if (!key) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new Response(key, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
