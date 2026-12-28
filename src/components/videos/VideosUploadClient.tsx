"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_PARALLEL_UPLOADS,
  computeMovingSpeed,
  estimateRemainingSeconds,
  formatBytes,
  formatDurationPt,
  type SpeedSample,
} from "@/lib/videos-chunking";
import { inspectVideoFile } from "@/lib/videos-mp4-parser";
import {
  IndexedDbQueueStorage,
  buildFileFingerprint,
  isBlobReadable,
  matchReselectedFiles,
  resumeReselectedItem,
  type ActiveLoteRecord,
  type QueueItemRecord,
  type QueueItemStatus,
} from "@/lib/videos-queue-store";
import {
  VideosUploadEngine,
  type ConcludeBatchResponse,
} from "@/lib/videos-uploader";
import {
  detectWeakNetworkCompressionSupport,
  type WeakNetworkSupport,
} from "@/lib/videos-compressor";

type VideosUploadClientProps = {
  configured: boolean;
  adminEmail: string;
};

function statusLabel(item: QueueItemRecord): string {
  switch (item.status) {
    case "na_fila":
      return "Na fila";
    case "compactando":
      return "Compactando (1080p)…";
    case "iniciando":
      return "Preparando envio…";
    case "enviando":
      return "Enviando";
    case "pausado_offline":
      return "Pausado — sem rede";
    case "aguardando_tentativa":
      return item.retryInSec
        ? `Tentando de novo em ${item.retryInSec}s`
        : "Tentando de novo…";
    case "precisa_reselecionar":
      return "Re-selecione para continuar";
    case "concluido":
      return "Concluído";
    case "erro":
      return "Erro";
  }
}

function statusBadgeClass(status: QueueItemStatus): string {
  switch (status) {
    case "concluido":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-200";
    case "enviando":
    case "iniciando":
    case "compactando":
      return "border-brand/50 bg-brand/20 text-cream";
    case "erro":
    case "precisa_reselecionar":
    case "pausado_offline":
    case "aguardando_tentativa":
      return "border-brand/40 bg-brand/10 text-cream";
    default:
      return "border-white/15 bg-white/5 text-muted";
  }
}

function createItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function VideosUploadClient({
  configured,
  adminEmail,
}: VideosUploadClientProps) {
  const router = useRouter();
  const storageRef = useRef<IndexedDbQueueStorage | null>(null);
  const engineRef = useRef<VideosUploadEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const reselectInputRef = useRef<HTMLInputElement | null>(null);
  const speedSamplesRef = useRef<SpeedSample[]>([]);

  const [hydrated, setHydrated] = useState(false);
  const [online, setOnline] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [lote, setLote] = useState<ActiveLoteRecord | null>(null);
  const [items, setItems] = useState<QueueItemRecord[]>([]);
  const [liveBytesMap, setLiveBytesMap] = useState<Record<string, number>>({});
  const [sending, setSending] = useState(false);
  const [speedBytesPerSec, setSpeedBytesPerSec] = useState(0);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [concludedInfo, setConcludedInfo] =
    useState<ConcludeBatchResponse | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  // Opção experimental "rede fraca": sempre DESLIGADA por padrão
  const [weakNetworkEnabled, setWeakNetworkEnabled] = useState(false);
  const [weakNetworkSupport, setWeakNetworkSupport] =
    useState<WeakNetworkSupport>({ supported: false });

  const syncEngineAndStart = useCallback(
    async (nextLote: ActiveLoteRecord | null, nextItems: QueueItemRecord[], desc: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.setState(nextLote, nextItems);
      setSending(true);
      setGlobalError(null);
      try {
        await engine.start(desc);
      } finally {
        setSending(false);
      }
    },
    [],
  );

  // Inicializa IndexedDB, engine e restaura fila persistida
  useEffect(() => {
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    void detectWeakNetworkCompressionSupport().then(setWeakNetworkSupport);

    const storage = new IndexedDbQueueStorage();
    storageRef.current = storage;

    const engine = new VideosUploadEngine({
      storage,
      parallelLimit: DEFAULT_PARALLEL_UPLOADS,
      callbacks: {
        onItemChange: (updated) => {
          setItems((prev) => {
            const exists = prev.some((item) => item.id === updated.id);
            return exists
              ? prev.map((item) => (item.id === updated.id ? updated : item))
              : [...prev, updated];
          });
          setLiveBytesMap((prev) => ({
            ...prev,
            [updated.id]: Math.max(
              prev[updated.id] ?? 0,
              updated.bytesConfirmados,
            ),
          }));
        },
        onItemLiveBytes: (itemId, bytes) => {
          setLiveBytesMap((prev) => {
            const next = { ...prev, [itemId]: bytes };
            const totalLoaded = Object.values(next).reduce((a, b) => a + b, 0);
            const now = Date.now();
            speedSamplesRef.current = [
              ...speedSamplesRef.current.filter((s) => now - s.at <= 10_000),
              { at: now, bytes: totalLoaded },
            ];
            setSpeedBytesPerSec(computeMovingSpeed(speedSamplesRef.current, now));
            return next;
          });
        },
        onLoteChange: (updatedLote) => {
          setLote(updatedLote);
          if (updatedLote.descricao) {
            setDescricao(updatedLote.descricao);
          }
        },
        onConcluded: (result) => {
          setConcludedInfo(result);
          setSpeedBytesPerSec(0);
        },
        onError: (message) => {
          setGlobalError(message);
        },
        onWakeLockChange: (active) => {
          setWakeLockActive(active);
        },
      },
    });
    engineRef.current = engine;

    let cancelled = false;
    void (async () => {
      try {
        const snapshot = await storage.load();
        if (cancelled) return;

        const restoredItems: QueueItemRecord[] = [];
        const initialBytes: Record<string, number> = {};
        let hasReadableInProgress = false;

        for (const item of snapshot.items) {
          initialBytes[item.id] = item.bytesConfirmados;
          if (item.status === "concluido") {
            restoredItems.push(item);
            continue;
          }
          const readable = await isBlobReadable(item.blob, item.tamanho);
          if (readable && item.blob) {
            engine.attachBlob(item.id, item.blob);
            restoredItems.push({
              ...item,
              status: item.sessionUrl ? "enviando" : "na_fila",
              retryInSec: null,
            });
            hasReadableInProgress = true;
          } else {
            restoredItems.push({
              ...item,
              status: "precisa_reselecionar",
              erro: item.compactado
                ? "Cópia compactada indisponível. Re-selecione o original para reiniciar este vídeo."
                : "Re-selecione este vídeo para continuar de onde parou.",
              retryInSec: null,
            });
          }
        }

        setLote(snapshot.lote);
        if (snapshot.lote?.descricao) {
          setDescricao(snapshot.lote.descricao);
        }
        setItems(restoredItems);
        setLiveBytesMap(initialBytes);
        engine.setState(snapshot.lote, restoredItems);

        if (snapshot.lote?.concluido && snapshot.lote.loteId && snapshot.lote.nome) {
          setConcludedInfo({
            ok: true,
            loteId: snapshot.lote.loteId,
            nome: snapshot.lote.nome,
            descricao: snapshot.lote.descricao,
            status: snapshot.lote.concluidoStatus ?? "completo",
            manifestFileId: snapshot.lote.manifestFileId ?? "",
            totalBytes: restoredItems.reduce((sum, item) => sum + item.tamanho, 0),
          });
        } else if (
          configured &&
          snapshot.lote?.loteId &&
          !snapshot.lote.concluido &&
          hasReadableInProgress
        ) {
          // Retomada automática ao reabrir o app com um lote já iniciado
          void syncEngineAndStart(
            snapshot.lote,
            restoredItems,
            snapshot.lote.descricao,
          );
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();

    const handleOnline = () => {
      setOnline(true);
      engine.notifyOnlineOrVisible();
    };
    const handleOffline = () => {
      setOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        engine.notifyOnlineOrVisible();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      void engine.stop();
    };
  }, [configured, syncEngineAndStart]);

  useEffect(() => {
    engineRef.current?.setWeakNetworkCompress(weakNetworkEnabled);
  }, [weakNetworkEnabled]);

  const handleFilesSelected = async (
    event: ChangeEvent<HTMLInputElement>,
    mode: "add" | "reselect",
  ) => {
    if (!hydrated || sending) return;
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const selected = Array.from(fileList);
    event.target.value = "";

    setGlobalError(null);
    const storage = storageRef.current;
    const engine = engineRef.current;

    await storage?.load();
    const { matched, unmatched } = matchReselectedFiles(items, selected);
    const updatedMap = new Map<string, QueueItemRecord>();

    for (const { item, file } of matched) {
      const resumed = await resumeReselectedItem(item, file);
      if (item.compactado && !resumed.compactado) {
        const inspected = await inspectVideoFile(file);
        Object.assign(resumed, inspected, { avisos: [...resumed.avisos, ...inspected.avisos] });
      }
      if (resumed.blob) engine?.attachBlob(item.id, resumed.blob);
      setLiveBytesMap((prev) => ({ ...prev, [item.id]: resumed.bytesConfirmados }));
      await storage?.saveItem(resumed);
      updatedMap.set(item.id, resumed);
    }

    const created: QueueItemRecord[] = [];
    if (mode === "add" || matched.length === 0) {
      for (const file of unmatched) {
        const id = createItemId();
        const inspected = await inspectVideoFile(file);
        const record: QueueItemRecord = {
          id,
          fingerprint: buildFileFingerprint(file),
          nome: file.name,
          nomeUpload: file.name,
          tamanho: file.size,
          mimeType: file.type || "video/mp4",
          lastModified: file.lastModified,
          loteId: lote?.loteId ?? null,
          sessionUrl: null,
          sessionCreatedAt: null,
          bytesConfirmados: 0,
          driveFileId: null,
          status: "na_fila",
          erro: null,
          retryInSec: null,
          codec: inspected.codec,
          largura: inspected.largura,
          altura: inspected.altura,
          duracao: inspected.duracao,
          avisos: inspected.avisos,
          compactado: false,
          blob: file,
        };
        engine?.attachBlob(id, file);
        await storage?.saveItem(record);
        created.push(record);
      }
    }

    const nextItems = [
      ...items.map((item) => updatedMap.get(item.id) ?? item),
      ...created,
    ];
    setItems(nextItems);
    engine?.setState(lote, nextItems);

    if (mode === "reselect" && matched.length > 0 && lote?.loteId && !lote.concluido) {
      void syncEngineAndStart(lote, nextItems, lote.descricao || descricao.trim());
    }
  };

  const handleStartUpload = async () => {
    setGlobalError(null);
    const trimmed = descricao.trim();
    if (trimmed.length < 2) {
      setGlobalError("Escreva uma descrição curta para o lote antes de enviar.");
      return;
    }
    if (items.length === 0) {
      setGlobalError("Escolha pelo menos um vídeo para enviar.");
      return;
    }
    if (!configured) {
      setGlobalError("Configuração do Google Drive pendente no servidor.");
      return;
    }

    // Reabilita itens com erro para nova tentativa
    const nextItems = items.map((item) =>
      item.status === "erro"
        ? { ...item, status: "na_fila" as const, erro: null, retryInSec: null }
        : item,
    );
    setItems(nextItems);
    speedSamplesRef.current = [];
    await syncEngineAndStart(lote, nextItems, trimmed);
  };

  const handlePauseUpload = async () => {
    await engineRef.current?.stop();
    setSending(false);
    setSpeedBytesPerSec(0);
  };

  const handleRemoveItem = async (id: string) => {
    if (sending) return;
    await storageRef.current?.deleteItem(id);
    const next = items.filter((item) => item.id !== id);
    setItems(next);
    engineRef.current?.setState(lote, next);
  };

  const handleNewBatch = async () => {
    await engineRef.current?.stop();
    await storageRef.current?.clearAll();
    setSending(false);
    setLote(null);
    setItems([]);
    setLiveBytesMap({});
    setDescricao("");
    setConcludedInfo(null);
    setGlobalError(null);
    setSpeedBytesPerSec(0);
    speedSamplesRef.current = [];
    engineRef.current?.setState(null, []);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await engineRef.current?.stop();
      await fetch("/api/videos/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  };

  const totals = useMemo(() => {
    const totalBytes = items.reduce((sum, item) => sum + item.tamanho, 0);
    const uploadedBytes = items.reduce((sum, item) => {
      if (item.status === "concluido") return sum + item.tamanho;
      return sum + Math.min(item.tamanho, liveBytesMap[item.id] ?? item.bytesConfirmados);
    }, 0);
    const completedCount = items.filter((item) => item.status === "concluido").length;
    const needsReselectCount = items.filter(
      (item) => item.status === "precisa_reselecionar",
    ).length;
    const percent =
      totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)) : 0;
    const etaSec = sending
      ? estimateRemainingSeconds(totalBytes - uploadedBytes, speedBytesPerSec)
      : null;

    return {
      totalBytes,
      uploadedBytes,
      completedCount,
      needsReselectCount,
      percent,
      etaSec,
    };
  }, [items, liveBytesMap, sending, speedBytesPerSec]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {/* Topo mínimo sem navegação do site ou admin */}
      <header className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo estático */}
          <img
            src="/branding/logo-wordmark.webp"
            alt="Garagem"
            width={132}
            height={24}
            className="h-6 w-auto"
          />
          <span className="rounded bg-brand px-2 py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-cream">
            Vídeos
          </span>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          aria-label={`Sair (${adminEmail})`}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-ink px-3.5 text-sm font-medium text-muted transition touch-manipulation hover:border-brand/50 hover:text-cream disabled:opacity-50"
        >
          {loggingOut ? "Saindo…" : "Sair"}
        </button>
      </header>

      {/* Aviso fixo de tela ligada (regra crítica no iOS) */}
      <div
        role="note"
        className="mt-4 flex items-start gap-2.5 rounded-xl border border-brand/40 bg-brand/10 px-3.5 py-3 text-xs leading-relaxed text-cream"
      >
        <span
          className="mt-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-brand"
          aria-hidden="true"
        />
        <div className="flex-1">
          <p className="font-semibold">
            Mantenha o app aberto e a tela ligada — o iPhone pausa o envio em
            segundo plano.
          </p>
          {wakeLockActive ? (
            <p className="mt-0.5 text-[11px] text-muted">
              Tela mantida ativa automaticamente durante o envio.
            </p>
          ) : null}
        </div>
      </div>

      {/* Alerta de ausência de rede */}
      {!online ? (
        <div
          role="status"
          className="mt-3 rounded-xl border border-brand bg-brand/20 px-4 py-3 text-sm font-semibold text-cream"
        >
          Sem internet. O envio pausou e vai continuar sozinho assim que o sinal
          voltar.
        </div>
      ) : null}

      {/* Pendência de configuração do Google Drive no servidor */}
      {!configured ? (
        <section className="mt-5 rounded-xl border border-brand/50 bg-ink p-5">
          <h1 className="font-display text-lg font-bold text-cream">
            Configuração pendente
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            O envio para o Google Drive ainda não foi ativado neste ambiente.
            Defina as variáveis de credencial do Drive no servidor e recarregue
            o aplicativo.
          </p>
        </section>
      ) : null}

      {/* Tela de sucesso ao concluir o lote */}
      {concludedInfo ? (
        <section
          aria-live="polite"
          className="mt-5 rounded-xl border border-emerald-500/40 bg-ink p-5"
        >
          <p className="font-display text-xl font-bold text-cream">
            {concludedInfo.status === "parcial"
              ? "Lote enviado parcialmente"
              : "Lote enviado"}
          </p>
          <p className="mt-1.5 text-sm text-muted">
            Pasta no Google Drive:
          </p>
          <p className="mt-1 break-all rounded-lg border border-white/10 bg-asphalt px-3 py-2 font-mono text-sm text-cream">
            {concludedInfo.nome}
          </p>
          <p className="mt-3 text-xs text-muted">
            {totals.completedCount}{" "}
            {totals.completedCount === 1 ? "vídeo" : "vídeos"} ·{" "}
            {formatBytes(concludedInfo.totalBytes || totals.totalBytes)}
          </p>
          <button
            type="button"
            onClick={handleNewBatch}
            className="mt-5 min-h-[52px] w-full rounded-xl bg-brand px-4 py-3 font-display text-base font-bold uppercase tracking-wide text-cream transition touch-manipulation hover:bg-brand-dark"
          >
            Enviar novo lote
          </button>
        </section>
      ) : null}

      {/* Formulário principal */}
      {!concludedInfo ? (
        <main className="mt-5 flex-1 space-y-4">
          <div className="rounded-xl border border-white/10 bg-ink p-4">
            <label
              htmlFor="lote-descricao"
              className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted"
            >
              Descrição do lote
            </label>
            <input
              id="lote-descricao"
              type="text"
              maxLength={120}
              disabled={Boolean(lote?.loteId)}
              value={descricao}
              onChange={(event) => setDescricao(event.target.value)}
              placeholder="Ex.: Civic prata 2020 — externo e interno"
              className="min-h-[48px] w-full rounded-lg border border-white/15 bg-asphalt px-3.5 py-3 text-base text-cream outline-none transition touch-manipulation focus:border-brand disabled:opacity-60"
            />
            {lote?.nome ? (
              <p className="mt-2 truncate text-xs text-muted">
                Pasta: <span className="font-mono text-cream">{lote.nome}</span>
              </p>
            ) : null}
          </div>

          {/* Seletor de vídeos (sem capture, accept amplo para não forçar conversão no iOS) */}
          <div className="rounded-xl border border-white/10 bg-ink p-4">
            <input
              ref={fileInputRef}
              id="videos-file-input"
              type="file"
              multiple
              accept="video/*,.mov,.mp4,.m4v,.hevc"
              disabled={!hydrated || sending}
              onChange={(event) => void handleFilesSelected(event, "add")}
              className="sr-only"
            />
            <input
              ref={reselectInputRef}
              id="videos-reselect-input"
              type="file"
              multiple
              accept="video/*,.mov,.mp4,.m4v,.hevc"
              disabled={!hydrated || sending}
              onChange={(event) => void handleFilesSelected(event, "reselect")}
              className="sr-only"
            />

            <button
              type="button"
              disabled={!hydrated || !configured || sending}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand/60 bg-asphalt px-4 py-3.5 font-display text-base font-bold text-cream transition touch-manipulation hover:border-brand hover:bg-brand/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>
                {items.length > 0 ? "Adicionar mais vídeos" : "Escolher vídeos"}
              </span>
            </button>
            <p className="mt-2.5 text-xs leading-relaxed text-muted">
              No iPhone, para enviar o arquivo bruto sem conversão para 720p,
              prefira selecionar pelo app <strong className="text-cream">Arquivos</strong>.
            </p>
          </div>

          {/* Banner de re-seleção após recarregar o PWA no iOS */}
          {totals.needsReselectCount > 0 ? (
            <div
              role="alert"
              className="rounded-xl border border-brand bg-brand/15 p-4"
            >
              <p className="text-sm font-semibold text-cream">
                Retomar envio sem recomeçar do zero
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {totals.needsReselectCount}{" "}
                {totals.needsReselectCount === 1
                  ? "vídeo precisa ser re-selecionado"
                  : "vídeos precisam ser re-selecionados"}{" "}
                após reabrir o aplicativo. Escolha os mesmos arquivos para
                continuar do ponto exato onde parou.
              </p>
              <button
                type="button"
                disabled={!hydrated || sending}
                onClick={() => reselectInputRef.current?.click()}
                className="mt-3 min-h-[44px] w-full rounded-lg bg-brand px-4 py-2.5 font-display text-sm font-bold uppercase tracking-wide text-cream transition touch-manipulation hover:bg-brand-dark"
              >
                Re-selecionar vídeos para continuar
              </button>
            </div>
          ) : null}

          {/* Opção experimental: rede fraca (padrão DESLIGADO) */}
          <div className="rounded-xl border border-white/10 bg-ink p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="weak-network-toggle"
                    className="text-sm font-semibold text-cream"
                  >
                    Rede fraca: compactar no iPhone antes de enviar
                  </label>
                  <span className="rounded border border-white/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                    Experimental
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {weakNetworkSupport.supported
                    ? `Padrão desligado (envia original). Quando ligado, gera cópia 1080p (~10 Mbps, ${weakNetworkSupport.codec}) mantendo o áudio.`
                    : weakNetworkSupport.reason ||
                      "Indisponível neste aparelho; os vídeos serão enviados no formato original."}
                </p>
              </div>
              <button
                id="weak-network-toggle"
                type="button"
                role="switch"
                aria-checked={weakNetworkEnabled}
                disabled={!weakNetworkSupport.supported || sending || Boolean(lote?.loteId)}
                onClick={() => setWeakNetworkEnabled((prev) => !prev)}
                className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition touch-manipulation disabled:cursor-not-allowed disabled:opacity-40 ${
                  weakNetworkEnabled
                    ? "border-brand bg-brand"
                    : "border-white/20 bg-asphalt"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-cream transition-transform ${
                    weakNetworkEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>

          {globalError ? (
            <p
              role="alert"
              className="rounded-xl border border-brand/60 bg-brand/15 px-4 py-3 text-sm text-cream"
            >
              {globalError}
            </p>
          ) : null}

          {/* Botão principal Enviar / Pausar */}
          <div className="flex gap-3">
            {!sending ? (
              <button
                type="button"
                disabled={!hydrated || !configured || items.length === 0}
                onClick={() => void handleStartUpload()}
                className="min-h-[54px] flex-1 rounded-xl bg-brand px-5 py-3.5 font-display text-base font-bold uppercase tracking-wide text-cream transition touch-manipulation hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {lote?.loteId ? "Retomar envio" : "Enviar vídeos"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handlePauseUpload()}
                className="min-h-[54px] flex-1 rounded-xl border border-brand bg-ink px-5 py-3.5 font-display text-base font-bold uppercase tracking-wide text-cream transition touch-manipulation hover:bg-brand/15"
              >
                Pausar envio
              </button>
            )}
          </div>

          {/* Resumo geral de progresso */}
          {items.length > 0 ? (
            <section
              aria-label="Progresso geral"
              className="rounded-xl border border-white/10 bg-ink p-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-sm font-bold text-cream">
                  Total ({totals.completedCount}/{items.length})
                </span>
                <span className="font-display text-lg font-bold text-cream">
                  {totals.percent}%
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-asphalt">
                <div
                  className="h-full rounded-full bg-brand transition-[width] duration-200"
                  style={{ width: `${totals.percent}%` }}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>
                  {formatBytes(totals.uploadedBytes)} /{" "}
                  {formatBytes(totals.totalBytes)}
                </span>
                <span>
                  {sending
                    ? speedBytesPerSec > 0
                      ? `${formatBytes(speedBytesPerSec)}/s · resta ${formatDurationPt(totals.etaSec)}`
                      : "Calculando velocidade…"
                    : `${DEFAULT_PARALLEL_UPLOADS} arquivos em paralelo`}
                </span>
              </div>
            </section>
          ) : null}

          {/* Lista por arquivo */}
          {items.length > 0 ? (
            <ul className="space-y-3" aria-label="Vídeos do lote">
              {items.map((item) => {
                const liveBytes =
                  item.status === "concluido"
                    ? item.tamanho
                    : Math.min(
                        item.tamanho,
                        liveBytesMap[item.id] ?? item.bytesConfirmados,
                      );
                const pct =
                  item.tamanho > 0
                    ? Math.min(100, Math.round((liveBytes / item.tamanho) * 100))
                    : 0;
                const techMeta = [
                  item.codec,
                  item.largura && item.altura
                    ? `${item.largura}×${item.altura}`
                    : null,
                  item.duracao ? formatDurationPt(item.duracao) : null,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-white/10 bg-ink p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-cream">
                          {item.nomeUpload}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {formatBytes(liveBytes)} / {formatBytes(item.tamanho)}
                          {techMeta ? ` · ${techMeta}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold ${statusBadgeClass(item.status)}`}
                      >
                        {statusLabel(item)}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center gap-3">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-asphalt">
                        <div
                          className={`h-full rounded-full transition-[width] duration-200 ${
                            item.status === "concluido"
                              ? "bg-emerald-500"
                              : "bg-brand"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-mono text-xs text-cream">
                        {pct}%
                      </span>
                    </div>

                    {item.erro ? (
                      <p className="mt-2 text-xs text-brand-light">
                        {item.erro}
                      </p>
                    ) : null}

                    {item.avisos.length > 0 ? (
                      <div className="mt-2.5 space-y-1.5">
                        {item.avisos.map((aviso, index) => (
                          <p
                            key={`${item.id}-aviso-${index}`}
                            className="rounded-lg border border-brand/40 bg-brand/10 px-3 py-2 text-xs leading-relaxed text-cream"
                          >
                            {aviso}
                          </p>
                        ))}
                      </div>
                    ) : null}

                    {!sending && item.status !== "concluido" && !lote?.loteId ? (
                      <div className="mt-2.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleRemoveItem(item.id)}
                          className="min-h-[44px] px-3 text-xs font-medium text-muted transition touch-manipulation hover:text-cream"
                        >
                          Remover
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {items.length > 0 && !sending ? (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => void handleNewBatch()}
                className="min-h-[44px] px-4 text-xs font-medium text-muted underline underline-offset-4 transition touch-manipulation hover:text-cream"
              >
                Limpar lote atual
              </button>
            </div>
          ) : null}
        </main>
      ) : null}
    </div>
  );
}
