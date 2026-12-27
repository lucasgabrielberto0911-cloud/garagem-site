/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactCompiler: true,
  compiler: {
    removeConsole: {
      exclude: ["error", "warn", "info"],
    },
  },
  images: {
    // Um formato só: avif+webp duplicava cada foto na cota da Vercel.
    formats: ["image/webp"],
    // 96 = miniatura da galeria; 384 cobre card 50vw. Menos widths = menos transformações.
    deviceSizes: [640, 828, 1080],
    imageSizes: [96, 384],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // Cota Hobby de Image Optimization esgotada: /_next/image devolve 402
    // (OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED) e o estoque/galeria ficam
    // sem foto. Veículos usam /fotos com CDN e redução local via sharp;
    // não dependem da cota de /_next/image. /branding segue sem transformação.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "vesmqhyxautgtvgccweo.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "vesmqhyxautgtvgccweo.supabase.co",
        pathname: "/storage/v1/render/image/public/**",
      },
    ],
  },
  serverExternalPackages: [
    "heic-convert",
    "heic-decode",
    "libheif-js",
    "sharp",
  ],
  outputFileTracingExcludes: {
    "/api/chat/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
      "./node_modules/heic-decode/**",
      "./node_modules/libheif-js/**",
    ],
    "/api/estoque/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    // O download JPG fica em /api/foto-jpg (precisa do sharp). Não mover
    // essa rota para /api/veiculos — este prefixo exclui o sharp de propósito.
    "/api/veiculos/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    "/api/meta/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    "/catalog/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    "/api/health/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    "/api/auth/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
    ],
    "/api/videos/**": [
      "./node_modules/sharp/**",
      "./node_modules/heic-convert/**",
      "./node_modules/heic-decode/**",
      "./node_modules/libheif-js/**",
    ],
  },
  async headers() {
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
    ];
    const immutable = [
      {
        key: "Cache-Control",
        value: "public, max-age=31536000, immutable",
      },
    ];
    const sw = [
      { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
      { key: "Service-Worker-Allowed", value: "/" },
    ];
    const agentDiscoveryHeaders = [
      {
        key: "Link",
        value:
          '</llms.txt>; rel="describedby"; type="text/markdown", </llms-full.txt>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap"; type="application/xml"',
      },
    ];
    const agentDiscoverySources = [
      "/",
      "/estoque",
      "/estoque/:path*",
      "/seminovos",
      "/seminovos/:path*",
      "/modelos",
      "/marca/:path*",
      "/modelo/:path*",
      "/guias",
      "/guias/:path*",
      "/guia/:path*",
      "/financiamento",
      "/troca",
      "/vender",
      "/como-funciona",
      "/faq",
      "/sobre",
      "/contato",
      "/privacidade",
      "/cidades",
      "/vendidos",
    ];
    return [
      { source: "/(.*)", headers: security },
      ...agentDiscoverySources.map((source) => ({
        source,
        headers: agentDiscoveryHeaders,
      })),
      { source: "/api/admin/compra/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/api/admin/fipe-historico", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      {
        source: "/admin",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/admin/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/atalho/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/videos-app",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/videos-app/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/api/videos/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      { source: "/sw.js", headers: sw },
      { source: "/videos-sw.js", headers: sw },
      { source: "/videos-icons/:path*", headers: immutable },
      {
        source: "/manifest.webmanifest",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      { source: "/branding/:path*", headers: immutable },
      { source: "/icons/:path*", headers: immutable },
      { source: "/favicon.png", headers: immutable },
      { source: "/apple-touch-icon.png", headers: immutable },
      { source: "/og.png", headers: immutable },
      { source: "/screenshots/:path*", headers: immutable },
    ];
  },
  async rewrites() {
    // Rewrites internos do subdomínio isolado Garagem Vídeos.
    // Executam em `beforeFiles` (depois de `src/proxy.ts`, antes do filesystem/App Router):
    // - `src/proxy.ts` valida host, bloqueia rotas do site (404) e exige sessão JWT em `/`.
    // - O rewrite aqui é sempre interno (sem depender de `initUrl`/`NextURL`), funcionando
    //   tanto na Vercel (`videos.suagaragem.net`) quanto em `next start --hostname 127.0.0.1`
    //   (`videos.localhost`), e sem conflitar com `/manifest.webmanifest` do site principal.
    const videosRoutes = [
      { source: "/", destination: "/videos-app" },
      { source: "/login", destination: "/videos-app/login" },
      {
        source: "/manifest.webmanifest",
        destination: "/videos-app/manifest.webmanifest",
      },
      {
        source: "/apple-touch-icon.png",
        destination: "/videos-icons/apple-touch-icon.png",
      },
      { source: "/favicon.png", destination: "/videos-icons/icon-192.png" },
      { source: "/favicon.ico", destination: "/videos-icons/icon-192.png" },
    ];
    return {
      beforeFiles: videosRoutes.map(({ source, destination }) => ({
        source,
        has: [{ type: "header", key: "x-garagem-videos-rewrite", value: "1" }],
        destination,
      })),
    };
  },
  async redirects() {
    // Anúncios apagados do banco (antes do fluxo "vendido").
    // statusCode 301 — `permanent: true` no Next vira 308. Em produção a
    // mesma lista está em vercel.json para a borda pegar também /url/.
    const retiredListings = [
      "/honda-hrv-2020",
      "/chevrolet-cruze-lt",
      "/etios-xls-2018",
      "/estoque/toyota-etios-xs-xs-1-5-16v-flex-automatico-2017-cmturwtw30000l804s8700mu4",
    ];
    const trustAnchorRedirects = [
      ["/about", "/sobre"],
      ["/contact", "/contato"],
      ["/privacy", "/privacidade"],
    ];
    return [
      {
        source: "/",
        has: [{ type: "host", value: "suagaragem.net" }],
        destination: "https://www.suagaragem.net/",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "suagaragem.net" }],
        destination: "https://www.suagaragem.net/:path*",
        permanent: true,
      },
      ...["vendidos", "vender", "links"].map((sub) => ({
        source: "/:path*",
        has: [{ type: "host", value: `${sub}.suagaragem.net` }],
        destination: `https://www.suagaragem.net/${sub}`,
        permanent: true,
      })),
      ...trustAnchorRedirects.flatMap(([source, destination]) => [
        { source, destination, statusCode: 301 },
        { source: `${source}/`, destination, statusCode: 301 },
      ]),
      ...retiredListings.flatMap((source) => [
        { source, destination: "/estoque", statusCode: 301 },
        { source: `${source}/`, destination: "/estoque", statusCode: 301 },
      ]),
    ];
  },
};

export default nextConfig;
