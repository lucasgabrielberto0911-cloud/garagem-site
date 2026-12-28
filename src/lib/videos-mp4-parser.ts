export type ParsedVideoMetadata = {
  codec?: string;
  codecFourCc?: string;
  largura?: number;
  altura?: number;
  duracao?: number;
};

export type VideoInspectionResult = ParsedVideoMetadata & {
  avisos: string[];
};

const VIDEO_CODEC_MAP: Record<string, string> = {
  hvc1: "HEVC",
  hev1: "HEVC",
  avc1: "H.264",
  avc3: "H.264",
  av01: "AV1",
  mp4v: "MPEG-4",
  apch: "ProRes",
  apcn: "ProRes",
  apcs: "ProRes",
  apco: "ProRes",
  ap4h: "ProRes",
  vp09: "VP9",
};

const CONTAINER_BOXES = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts"]);

function readFourCc(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readUint64AsNumber(view: DataView, offset: number): number {
  const high = view.getUint32(offset);
  const low = view.getUint32(offset + 4);
  return high * 2 ** 32 + low;
}

function parseMvhd(view: DataView, start: number, end: number): number | undefined {
  if (end - start < 20) return undefined;
  const version = view.getUint8(start);
  if (version === 0) {
    if (end - start < 20) return undefined;
    const timescale = view.getUint32(start + 12);
    const duration = view.getUint32(start + 16);
    if (timescale > 0 && duration > 0) {
      return Math.round((duration / timescale) * 100) / 100;
    }
  } else if (version === 1) {
    if (end - start < 32) return undefined;
    const timescale = view.getUint32(start + 20);
    const duration = readUint64AsNumber(view, start + 24);
    if (timescale > 0 && duration > 0) {
      return Math.round((duration / timescale) * 100) / 100;
    }
  }
  return undefined;
}

function parseTkhd(
  view: DataView,
  start: number,
  end: number,
): { largura: number; altura: number } | undefined {
  if (end - start < 84) return undefined;
  const version = view.getUint8(start);
  const widthOffset = version === 1 ? start + 88 : start + 76;
  const heightOffset = widthOffset + 4;
  if (heightOffset + 4 > end) return undefined;
  // tkhd width/height são fixed-point 16.16
  const largura = Math.round(view.getUint32(widthOffset) / 65536);
  const altura = Math.round(view.getUint32(heightOffset) / 65536);
  if (largura > 0 && altura > 0 && largura <= 16384 && altura <= 16384) {
    return { largura, altura };
  }
  return undefined;
}

function parseStsd(
  view: DataView,
  start: number,
  end: number,
): { codec: string; codecFourCc: string; largura?: number; altura?: number } | undefined {
  // FullBox (4 bytes version/flags) + entryCount (4 bytes)
  if (end - start < 16) return undefined;
  const entryCount = view.getUint32(start + 4);
  let cursor = start + 8;

  for (let i = 0; i < Math.min(entryCount, 8) && cursor + 8 <= end; i += 1) {
    const entrySize = view.getUint32(cursor);
    if (entrySize < 8 || cursor + entrySize > end) break;
    const fourCc = readFourCc(view, cursor + 4);
    const codec = VIDEO_CODEC_MAP[fourCc];
    if (codec) {
      let largura: number | undefined;
      let altura: number | undefined;
      // VisualSampleEntry: width/height ficam em offset +32 e +34 dentro da entrada
      if (entrySize >= 36 && cursor + 36 <= end) {
        const w = view.getUint16(cursor + 32);
        const h = view.getUint16(cursor + 34);
        if (w > 0 && h > 0 && w <= 16384 && h <= 16384) {
          largura = w;
          altura = h;
        }
      }
      return { codec, codecFourCc: fourCc, largura, altura };
    }
    cursor += entrySize;
  }
  return undefined;
}

function scanBoxes(
  view: DataView,
  start: number,
  end: number,
  result: ParsedVideoMetadata,
  depth = 0,
): void {
  if (depth > 8) return;
  let offset = start;

  while (offset + 8 <= end) {
    const rawSize = view.getUint32(offset);
    const type = readFourCc(view, offset + 4);
    let headerSize = 8;
    let boxSize = rawSize;

    if (rawSize === 1) {
      if (offset + 16 > end) break;
      boxSize = readUint64AsNumber(view, offset + 8);
      headerSize = 16;
    } else if (rawSize === 0) {
      boxSize = end - offset;
    }

    if (boxSize < headerSize || offset + boxSize > end) {
      // Se o moov veio parcial ou desalinhado (fatia de fim do arquivo),
      // procura o próximo marcador 'moov' mais adiante no buffer.
      break;
    }

    const bodyStart = offset + headerSize;
    const bodyEnd = offset + boxSize;

    if (type === "mvhd" && result.duracao === undefined) {
      const dur = parseMvhd(view, bodyStart, bodyEnd);
      if (dur !== undefined) result.duracao = dur;
    } else if (type === "tkhd") {
      const dims = parseTkhd(view, bodyStart, bodyEnd);
      if (dims && (!result.largura || dims.largura * dims.altura > result.largura * (result.altura ?? 0))) {
        result.largura = dims.largura;
        result.altura = dims.altura;
      }
    } else if (type === "stsd" && !result.codec) {
      const stsd = parseStsd(view, bodyStart, bodyEnd);
      if (stsd) {
        result.codec = stsd.codec;
        result.codecFourCc = stsd.codecFourCc;
        if (!result.largura && stsd.largura && stsd.altura) {
          result.largura = stsd.largura;
          result.altura = stsd.altura;
        }
      }
    } else if (CONTAINER_BOXES.has(type)) {
      scanBoxes(view, bodyStart, bodyEnd, result, depth + 1);
    }

    offset += boxSize;
  }
}

/**
 * Localiza uma caixa `moov` dentro de uma fatia arbitrária (ex.: últimos bytes
 * de um arquivo .mov/.mp4 onde o `moov` vem depois do `mdat`).
 */
function findMoovOffset(bytes: Uint8Array): number {
  for (let i = 4; i <= bytes.length - 4; i += 1) {
    if (
      bytes[i] === 0x6d && // m
      bytes[i + 1] === 0x6f && // o
      bytes[i + 2] === 0x6f && // o
      bytes[i + 3] === 0x76 // v
    ) {
      return i - 4;
    }
  }
  return -1;
}

/** Parser mínimo sem dependências de caixas MP4/MOV (moov/mvhd/trak/tkhd/stsd). */
export function parseMp4MetadataFromBuffer(
  bytes: Uint8Array,
): ParsedVideoMetadata {
  const result: ParsedVideoMetadata = {};
  if (bytes.byteLength < 16) return result;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  scanBoxes(view, 0, bytes.byteLength, result, 0);

  if (!result.codec && !result.largura) {
    const moovPos = findMoovOffset(bytes);
    if (moovPos >= 0 && moovPos + 8 <= bytes.byteLength) {
      scanBoxes(view, moovPos, bytes.byteLength, result, 0);
    }
  }

  return result;
}

/**
 * Detecta sinais de que o seletor do iOS converteu o vídeo para H.264 720p
 * ou gerou um arquivo aparado/reencodado. Nunca bloqueia o envio.
 */
export function detectIosConversionWarnings(input: {
  nome: string;
  codec?: string;
  codecFourCc?: string;
  largura?: number;
  altura?: number;
  compactado?: boolean;
}): string[] {
  if (input.compactado) return [];

  const avisos: string[] = [];
  const isH264 =
    input.codec === "H.264" ||
    input.codecFourCc === "avc1" ||
    input.codecFourCc === "avc3";

  // Em vídeo vertical (9:16), 720p aparece como 720x1280; usamos o menor lado.
  const shortSide =
    input.largura && input.altura
      ? Math.min(input.largura, input.altura)
      : input.altura;

  if (isH264 && shortSide !== undefined && shortSide <= 720) {
    avisos.push(
      "Este vídeo parece ter sido convertido pelo iPhone (H.264 720p). Para mandar o original sem perda, toque em Escolher pelo app Arquivos ou verifique Ajustes → Fotos → Manter Originais.",
    );
  }

  if (/^trim\.[a-f0-9-]+\.(mov|mp4)$/i.test(input.nome.trim())) {
    avisos.push(
      "Nome típico de vídeo reprocessado pelo iOS (trim.*). Se quiser o arquivo bruto original, salve no app Arquivos antes de selecionar.",
    );
  }

  return avisos;
}

async function readVideoElementDimensions(
  file: Blob,
): Promise<{ largura?: number; altura?: number; duracao?: number }> {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return {};
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    let done = false;
    const finish = (value: { largura?: number; altura?: number; duracao?: number }) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };

    const timer = window.setTimeout(() => finish({}), 3_000);
    video.onloadedmetadata = () => {
      finish({
        largura: video.videoWidth > 0 ? video.videoWidth : undefined,
        altura: video.videoHeight > 0 ? video.videoHeight : undefined,
        duracao:
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration * 100) / 100
            : undefined,
      });
    };
    video.onerror = () => finish({});
    video.src = url;
  });
}

/**
 * Lê início (512 KiB) e fim (2 MiB) do arquivo via File.slice para extrair
 * codec/resolução/duração sem carregar o vídeo inteiro na memória do iPhone.
 */
export async function inspectVideoFile(
  file: File,
): Promise<VideoInspectionResult> {
  const headLimit = Math.min(file.size, 512 * 1024);
  let parsed: ParsedVideoMetadata = {};

  try {
    const headBuf = await file.slice(0, headLimit).arrayBuffer();
    parsed = parseMp4MetadataFromBuffer(new Uint8Array(headBuf));

    if ((!parsed.codec || !parsed.largura) && file.size > headLimit) {
      const tailSize = Math.min(file.size, 2 * 1024 * 1024);
      const tailBuf = await file.slice(file.size - tailSize, file.size).arrayBuffer();
      const tailParsed = parseMp4MetadataFromBuffer(new Uint8Array(tailBuf));
      parsed = {
        codec: parsed.codec ?? tailParsed.codec,
        codecFourCc: parsed.codecFourCc ?? tailParsed.codecFourCc,
        largura: parsed.largura ?? tailParsed.largura,
        altura: parsed.altura ?? tailParsed.altura,
        duracao: parsed.duracao ?? tailParsed.duracao,
      };
    }
  } catch {
    // Leitura parcial pode falhar se o arquivo estiver indisponível; segue sem travar.
  }

  if (!parsed.largura || !parsed.altura || !parsed.duracao) {
    const elMeta = await readVideoElementDimensions(file);
    parsed = {
      ...parsed,
      largura: parsed.largura ?? elMeta.largura,
      altura: parsed.altura ?? elMeta.altura,
      duracao: parsed.duracao ?? elMeta.duracao,
    };
  }

  const avisos = detectIosConversionWarnings({
    nome: file.name,
    codec: parsed.codec,
    codecFourCc: parsed.codecFourCc,
    largura: parsed.largura,
    altura: parsed.altura,
  });

  return { ...parsed, avisos };
}
