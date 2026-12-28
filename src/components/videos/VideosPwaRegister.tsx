"use client";

import { useEffect } from "react";

/** Registra o service worker mínimo exclusivo do app Garagem Vídeos. */
export function VideosPwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/videos-sw.js", { scope: "/" })
      .catch(() => undefined);
  }, []);

  return null;
}
