export type ShareCapableNavigator = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
};

export type SharePromoResult = "shared" | "fallback" | "cancelled";

export function canSharePromoFiles(
  nav: ShareCapableNavigator | null | undefined,
  file: File,
): boolean {
  if (!nav || typeof nav.share !== "function") return false;
  if (typeof nav.canShare === "function") {
    try {
      return nav.canShare({ files: [file] });
    } catch {
      return false;
    }
  }
  return false;
}

function isAbortShareError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (error as { name?: unknown }).name === "AbortError";
}

export async function sharePromoFile(params: {
  blob: Blob;
  fileName: string;
  title: string;
  text?: string;
  navigatorImpl?: ShareCapableNavigator | null;
  onFallbackDownload: (blob: Blob, fileName: string) => void;
  onFallbackCopyText?: (text: string) => Promise<void> | void;
}): Promise<SharePromoResult> {
  const {
    blob,
    fileName,
    title,
    text,
    navigatorImpl = typeof navigator !== "undefined" ? navigator : null,
    onFallbackDownload,
    onFallbackCopyText,
  } = params;

  if (typeof File !== "undefined") {
    const file = new File([blob], fileName, {
      type: blob.type || "image/png",
    });

    if (canSharePromoFiles(navigatorImpl, file)) {
      try {
        await navigatorImpl!.share!({
          files: [file],
          title,
          ...(text ? { text } : {}),
        });
        return "shared";
      } catch (error) {
        if (isAbortShareError(error)) {
          return "cancelled";
        }
        // Falha inesperada da Web Share API cai no download + cópia
      }
    }
  }

  onFallbackDownload(blob, fileName);
  if (text && onFallbackCopyText) {
    try {
      await onFallbackCopyText(text);
    } catch {
      // Fallback de cópia é melhor esforço
    }
  }
  return "fallback";
}
