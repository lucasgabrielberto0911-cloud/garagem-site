export type WeakNetworkSupport = {
  supported: boolean;
  codec?: "HEVC" | "H.264";
  mimeType?: string;
  reason?: string;
};

export type CompressedVideoResult = {
  blob: Blob;
  nomeUpload: string;
  mimeType: string;
  compactado: boolean;
  codec?: string;
  largura?: number;
  altura?: number;
  aviso?: string;
};

const TARGET_MAX_LONG_EDGE = 1920;
const TARGET_MAX_SHORT_EDGE = 1080;
const TARGET_VIDEO_BITRATE = 10_000_000; // 10 Mbps (~8-12 Mbps)
const TARGET_AUDIO_BITRATE = 128_000;

export function buildCompressedFilename(originalName: string): string {
  const dot = originalName.lastIndexOf(".");
  const base = dot > 0 ? originalName.slice(0, dot) : originalName;
  const cleanBase = base.replace(/_compactado-1080p$/i, "");
  return `${cleanBase}_compactado-1080p.mp4`;
}

export function computeTarget1080pDimensions(
  width: number,
  height: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1920, height: 1080 };
  const isPortrait = height > width;
  const maxW = isPortrait ? TARGET_MAX_SHORT_EDGE : TARGET_MAX_LONG_EDGE;
  const maxH = isPortrait ? TARGET_MAX_LONG_EDGE : TARGET_MAX_SHORT_EDGE;
  const scale = Math.min(1, maxW / width, maxH / height);
  // Encoders de vídeo exigem dimensões pares
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  return {
    width: even(width * scale),
    height: even(height * scale),
  };
}

/**
 * Verifica se o aparelho suporta reencode em 1080p ~10 Mbps via WebCodecs
 * (`VideoEncoder.isConfigSupported`) e gravação MP4/WebM no navegador.
 */
export async function detectWeakNetworkCompressionSupport(): Promise<WeakNetworkSupport> {
  if (typeof window === "undefined") {
    return { supported: false, reason: "Disponível apenas no navegador." };
  }

  const encoderCtor = (
    window as unknown as {
      VideoEncoder?: {
        isConfigSupported?: (config: {
          codec: string;
          width: number;
          height: number;
          bitrate: number;
          framerate: number;
        }) => Promise<{ supported?: boolean }>;
      };
    }
  ).VideoEncoder;

  if (!encoderCtor || typeof encoderCtor.isConfigSupported !== "function") {
    return {
      supported: false,
      reason: "Este navegador não oferece WebCodecs para compactação local.",
    };
  }

  if (typeof MediaRecorder === "undefined") {
    return {
      supported: false,
      reason: "Gravação local de vídeo indisponível neste aparelho.",
    };
  }

  const candidates: Array<{
    webCodec: string;
    label: "HEVC" | "H.264";
    recorderMimes: string[];
  }> = [
    {
      webCodec: "hvc1.1.6.L120.90",
      label: "HEVC",
      recorderMimes: ["video/mp4;codecs=hvc1,mp4a.40.2", "video/mp4;codecs=hvc1", "video/mp4"],
    },
    {
      webCodec: "avc1.640028",
      label: "H.264",
      recorderMimes: ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4"],
    },
    {
      webCodec: "avc1.420028",
      label: "H.264",
      recorderMimes: ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"],
    },
  ];

  for (const candidate of candidates) {
    try {
      const check = await encoderCtor.isConfigSupported({
        codec: candidate.webCodec,
        width: 1920,
        height: 1080,
        bitrate: TARGET_VIDEO_BITRATE,
        framerate: 30,
      });
      if (!check?.supported) continue;

      const supportedMime = candidate.recorderMimes.find(
        (mime) =>
          typeof MediaRecorder.isTypeSupported === "function" &&
          MediaRecorder.isTypeSupported(mime),
      );
      if (supportedMime) {
        return {
          supported: true,
          codec: candidate.label,
          mimeType: supportedMime,
        };
      }
    } catch {
      // Tenta o próximo codec suportado
    }
  }

  return {
    supported: false,
    reason: "Aparelho sem suporte a compactação 1080p MP4 via WebCodecs.",
  };
}

/**
 * Modo experimental "rede fraca": reencoda o vídeo no aparelho em até 1080p
 * (~10 Mbps), mantendo áudio. Se falhar ou não reduzir o tamanho, cai
 * automaticamente para o arquivo original sem interromper o envio.
 */
export async function compressVideoForWeakNetwork(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<CompressedVideoResult> {
  const support = await detectWeakNetworkCompressionSupport();
  if (!support.supported || !support.mimeType) {
    return {
      blob: file,
      nomeUpload: file.name,
      mimeType: file.type || "application/octet-stream",
      compactado: false,
      aviso: "Compactação indisponível neste aparelho; enviando o arquivo original.",
    };
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.muted = false;
  video.crossOrigin = "anonymous";

  let audioCtx: AudioContext | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Falha ao carregar vídeo para compactação."));
    });

    const target = computeTarget1080pDimensions(
      video.videoWidth || 1920,
      video.videoHeight || 1080,
    );

    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Contexto 2D indisponível.");

    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Mantém o áudio do vídeo original quando o navegador permite WebAudio
    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        const source = audioCtx.createMediaElementSource(video);
        const destination = audioCtx.createMediaStreamDestination();
        source.connect(destination);
        for (const audioTrack of destination.stream.getAudioTracks()) {
          tracks.push(audioTrack);
        }
      }
    } catch {
      // Vídeo sem faixa de áudio ou bloqueio de WebAudio: segue com vídeo.
    }

    const combined = new MediaStream(tracks);
    const recorder = new MediaRecorder(combined, {
      mimeType: support.mimeType,
      videoBitsPerSecond: TARGET_VIDEO_BITRATE,
      audioBitsPerSecond: TARGET_AUDIO_BITRATE,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };

    const stopped = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("Erro durante a compactação."));
    });

    let rafId = 0;
    const drawFrame = () => {
      if (video.ended || video.paused) return;
      ctx.drawImage(video, 0, 0, target.width, target.height);
      if (Number.isFinite(video.duration) && video.duration > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((video.currentTime / video.duration) * 100)));
      }
      rafId = window.requestAnimationFrame(drawFrame);
    };

    recorder.start(1000);
    await video.play();
    drawFrame();

    await new Promise<void>((resolve, reject) => {
      video.onended = () => resolve();
      video.onerror = () => reject(new Error("Erro ao reproduzir vídeo para compactação."));
    });

    window.cancelAnimationFrame(rafId);
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    onProgress?.(100);

    const outputMime = support.mimeType.split(";")[0] || "video/mp4";
    const compressedBlob = new Blob(chunks, { type: outputMime });

    // Se não reduziu o tamanho, manda o original
    if (compressedBlob.size <= 0 || compressedBlob.size >= file.size) {
      return {
        blob: file,
        nomeUpload: file.name,
        mimeType: file.type || "application/octet-stream",
        compactado: false,
        aviso: "Compactação não reduziu o arquivo; enviando o original.",
      };
    }

    const ext = outputMime.includes("webm") ? ".webm" : ".mp4";
    const nomeUpload = buildCompressedFilename(file.name).replace(/\.mp4$/, ext);

    return {
      blob: compressedBlob,
      nomeUpload,
      mimeType: outputMime,
      compactado: true,
      codec: support.codec,
      largura: target.width,
      altura: target.height,
    };
  } catch {
    return {
      blob: file,
      nomeUpload: file.name,
      mimeType: file.type || "application/octet-stream",
      compactado: false,
      aviso: "Falha na compactação experimental; enviando o arquivo original.",
    };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    if (audioCtx) {
      audioCtx.close().catch(() => undefined);
    }
  }
}
