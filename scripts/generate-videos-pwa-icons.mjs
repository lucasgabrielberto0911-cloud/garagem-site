/**
 * Gera os ícones PWA do app "Garagem Vídeos" (videos.suagaragem.net)
 * a partir da wordmark oficial em public/branding/logo-wordmark.png.
 *
 *   node scripts/generate-videos-pwa-icons.mjs
 *
 * Saída: public/videos-icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon}.png
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const logoPath = path.join(root, "public/branding/logo-wordmark.png");
const outDir = path.join(root, "public/videos-icons");

const ASPHALT = { r: 13, g: 13, b: 15, alpha: 1 };

async function buildIcon({ size, filename, maskable = false }) {
  // Maskable mantém todos os elementos dentro da zona segura central (~72%)
  const safeRatio = maskable ? 0.66 : 0.8;
  const logoTargetWidth = Math.round(size * safeRatio);

  const logo = await sharp(logoPath)
    .resize({ width: logoTargetWidth, withoutEnlargement: false })
    .png()
    .toBuffer();
  const logoMeta = await sharp(logo).metadata();
  const logoW = logoMeta.width ?? logoTargetWidth;
  const logoH = logoMeta.height ?? Math.round(logoTargetWidth * 0.18);

  const badgeW = Math.round(size * (maskable ? 0.44 : 0.54));
  const badgeH = Math.round(size * (maskable ? 0.13 : 0.155));
  const badgeX = Math.round((size - badgeW) / 2);
  const logoTop = Math.round(size * 0.42 - logoH / 2);
  const badgeY = Math.round(logoTop + logoH + size * 0.08);
  const radius = Math.round(badgeH * 0.28);

  // Triângulo de play + texto "VÍDEOS" em off-white sobre fundo vermelho Garagem
  const playSize = Math.round(badgeH * 0.42);
  const playLeft = Math.round(badgeX + badgeW * 0.15);
  const playCenterY = Math.round(badgeY + badgeH / 2);
  const p1 = `${playLeft},${playCenterY - Math.round(playSize / 2)}`;
  const p2 = `${playLeft},${playCenterY + Math.round(playSize / 2)}`;
  const p3 = `${playLeft + Math.round(playSize * 0.92)},${playCenterY}`;
  const fontSize = Math.round(badgeH * 0.46);
  const textX = Math.round(playLeft + playSize * 1.45);
  const textY = Math.round(playCenterY + fontSize * 0.35);

  // Moldura vermelha sutil apenas no ícone não-maskable
  const borderStroke = maskable
    ? ""
    : `<rect x="${Math.round(size * 0.03)}" y="${Math.round(size * 0.03)}" width="${Math.round(size * 0.94)}" height="${Math.round(size * 0.94)}" rx="${Math.round(size * 0.14)}" fill="none" stroke="#E8181C" stroke-opacity="0.35" stroke-width="${Math.max(2, Math.round(size * 0.014))}"/>`;

  const overlaySvg = Buffer.from(`
    <svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="glow" cx="50%" cy="38%" r="60%">
          <stop offset="0%" stop-color="#E8181C" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#0D0D0F" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#glow)"/>
      ${borderStroke}
      <rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="${radius}" fill="#D91519"/>
      <polygon points="${p1} ${p2} ${p3}" fill="#F7F5F2"/>
      <text x="${textX}" y="${textY}" fill="#F7F5F2" font-size="${fontSize}" font-family="system-ui, -apple-system, sans-serif" font-weight="800" letter-spacing="${Math.max(1, Math.round(size * 0.004))}">VÍDEOS</text>
    </svg>
  `);

  await sharp({
    create: { width: size, height: size, channels: 4, background: ASPHALT },
  })
    .composite([
      { input: overlaySvg, top: 0, left: 0 },
      {
        input: logo,
        top: logoTop,
        left: Math.round((size - logoW) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, filename));
}

await mkdir(outDir, { recursive: true });
await buildIcon({ size: 192, filename: "icon-192.png" });
await buildIcon({ size: 512, filename: "icon-512.png" });
await buildIcon({ size: 512, filename: "icon-maskable-512.png", maskable: true });
await buildIcon({ size: 180, filename: "apple-touch-icon.png" });

console.log("Ícones PWA de Garagem Vídeos gerados em public/videos-icons/.");
