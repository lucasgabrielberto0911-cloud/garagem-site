/*
 * Service worker mínimo do app Garagem Vídeos (videos-v1).
 *
 * Cacheia apenas o shell estático (ícones, logo, manifest e assets imutáveis
 * de /_next/static). NUNCA intercepta /api/* nem requisições para outros
 * domínios (como googleapis.com).
 */
const VERSION = "garagem-videos-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = `${VERSION}-static`;

const SHELL_URLS = [
  "/manifest.webmanifest",
  "/videos-icons/icon-192.png",
  "/videos-icons/icon-512.png",
  "/videos-icons/apple-touch-icon.png",
  "/branding/logo-wordmark.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          SHELL_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !key.startsWith(VERSION))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Nunca intercepta origens externas (ex.: googleapis.com) nem rotas de API.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/videos-icons/") ||
    url.pathname.startsWith("/branding/");

  if (!isStaticAsset) return;

  event.respondWith(
    caches.open(STATIC_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        cache.put(request, response.clone()).catch(() => undefined);
      }
      return response;
    }),
  );
});
