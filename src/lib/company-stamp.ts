import { rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Dados oficiais do carimbo da empresa (constante única reutilizável). */
export const COMPANY_STAMP_LINES = [
  "CNPJ: 47.740.076/0001-17",
  "Insc. Est.: 083.959.29-7",
  "GARAGEM MOTORCYCLE LTDA",
  "Av. Castro Alves, nº 48 - B. Interlagos",
  "CEP: 29.903-168 - LINHARES - ES",
] as const;

/** Dimensões realistas do carimbo em pontos PDF (~6 × 3 cm em A4; 1 cm ≈ 28,35 pt). */
export const COMPANY_STAMP_WIDTH = 170;
export const COMPANY_STAMP_HEIGHT = 85;

const STAMP_INK = rgb(0.051, 0.051, 0.059); // #0D0D0F
const STAMP_BG = rgb(1, 1, 1);

export type DrawCompanyStampOptions = {
  /** Coordenada X do canto inferior esquerdo do carimbo (em pt). */
  x: number;
  /** Coordenada Y do canto inferior esquerdo do carimbo (em pt). */
  y: number;
  /** Largura do carimbo em pt (padrão: 170 pt ≈ 6 cm). */
  width?: number;
  /** Altura do carimbo em pt (padrão: 85 pt ≈ 3 cm). */
  height?: number;
  /** Fonte sem serifa condensada regular/média (linhas 2 a 5). */
  font: PDFFont;
  /** Fonte sem serifa condensada negrito (1ª linha: CNPJ). */
  fontBold: PDFFont;
  /** Linhas do carimbo (padrão: COMPANY_STAMP_LINES). */
  lines?: readonly string[];
};

function fitSize(text: string, font: PDFFont, target: number, maxWidth: number) {
  const width = font.widthOfTextAtSize(text, target);
  if (width <= maxWidth || width <= 0) return target;
  return (target * maxWidth) / width;
}

/**
 * Desenha em vetor o carimbo retangular da loja:
 * etiqueta branca, 4 cantos em colchete (L) e 5 linhas de texto centralizadas.
 */
export function drawCompanyStamp(page: PDFPage, options: DrawCompanyStampOptions) {
  const {
    x,
    y,
    width = COMPANY_STAMP_WIDTH,
    height = COMPANY_STAMP_HEIGHT,
    font,
    fontBold,
    lines = COMPANY_STAMP_LINES,
  } = options;

  // Etiqueta retangular branca.
  page.drawRectangle({ x, y, width, height, color: STAMP_BG });

  // Moldura apenas nos 4 cantos em forma de colchete / L.
  const thickness = Math.max(1.2, Math.min(1.6, height * 0.017));
  const half = thickness / 2;
  const armX = Math.min(14, width * 0.085);
  const armY = Math.min(12, height * 0.145);
  const left = x + half;
  const right = x + width - half;
  const bottom = y + half;
  const top = y + height - half;

  const corners: Array<[{ x: number; y: number }, { x: number; y: number }]> = [
    // Canto superior esquerdo
    [{ x, y: top }, { x: x + armX, y: top }],
    [{ x: left, y: y + height }, { x: left, y: y + height - armY }],
    // Canto superior direito
    [{ x: x + width - armX, y: top }, { x: x + width, y: top }],
    [{ x: right, y: y + height }, { x: right, y: y + height - armY }],
    // Canto inferior esquerdo
    [{ x, y: bottom }, { x: x + armX, y: bottom }],
    [{ x: left, y }, { x: left, y: y + armY }],
    // Canto inferior direito
    [{ x: x + width - armX, y: bottom }, { x: x + width, y: bottom }],
    [{ x: right, y }, { x: right, y: y + armY }],
  ];

  for (const [start, end] of corners) {
    page.drawLine({ start, end, thickness, color: STAMP_INK });
  }

  if (lines.length === 0) return;

  const scale = height / COMPANY_STAMP_HEIGHT;
  const padX = Math.max(8, width * 0.055);
  const maxTextW = width - padX * 2;

  const firstSize = fitSize(lines[0], fontBold, 14 * scale, maxTextW);
  const bodyLines = lines.slice(1);
  const bodySize = bodyLines.reduce(
    (min, line) => Math.min(min, fitSize(line, font, 10.8 * scale, maxTextW)),
    10.8 * scale,
  );

  const firstStep = 15.5 * scale;
  const bodyStep = 13.2 * scale;
  const span = bodyLines.length > 0 ? firstStep + (bodyLines.length - 1) * bodyStep : 0;
  // Altura visual aproximada das maiúsculas da 1ª linha (evita deslocamento por espaço de acentos).
  const topCapHeight = firstSize * 0.72;
  const bottomDescent = 1.5 * scale;
  const blockH = topCapHeight + span + bottomDescent;
  const firstBaselineY = y + height - (height - blockH) / 2 - topCapHeight;

  lines.forEach((line, index) => {
    const isFirst = index === 0;
    const lineFont = isFirst ? fontBold : font;
    const lineSize = isFirst ? firstSize : bodySize;
    const textW = lineFont.widthOfTextAtSize(line, lineSize);
    const textX = x + (width - textW) / 2;
    const textY = isFirst ? firstBaselineY : firstBaselineY - firstStep - (index - 1) * bodyStep;
    page.drawText(line, { x: textX, y: textY, size: lineSize, font: lineFont, color: STAMP_INK });
  });
}
