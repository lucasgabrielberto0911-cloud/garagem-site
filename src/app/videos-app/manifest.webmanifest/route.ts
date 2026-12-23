import { NextResponse } from "next/server";

const VIDEOS_MANIFEST = {
  name: "Garagem Vídeos",
  short_name: "Vídeos",
  description: "Envio direto de vídeos brutos da Garagem para o Google Drive.",
  id: "/",
  start_url: "/",
  scope: "/",
  display: "standalone",
  display_override: ["standalone", "minimal-ui"],
  background_color: "#0D0D0F",
  theme_color: "#0D0D0F",
  lang: "pt-BR",
  icons: [
    {
      src: "/videos-icons/apple-touch-icon.png",
      sizes: "180x180",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "/videos-icons/icon-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "/videos-icons/icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "/videos-icons/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};

export function GET() {
  return new NextResponse(JSON.stringify(VIDEOS_MANIFEST, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
