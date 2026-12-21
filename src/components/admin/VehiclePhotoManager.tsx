"use client";

import { photoQueueStorage } from "@/lib/admin-photo-queue-store";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { VehicleImage } from "@/components/VehicleImage";
import { ActionSheet, ActionSheetButton } from "@/components/admin/ActionSheet";
import {
  IconArrowDown,
  IconArrowUp,
  IconDownload,
  IconEye,
  IconImage,
  IconMore,
  IconStar,
  IconTrash,
} from "@/components/admin/icons";
import { PhotoGrid } from "@/components/admin/PhotoGrid";
import {
  PhotoZipFailuresNotice,
  type PhotoZipNoticeState,
} from "@/components/admin/PhotoZipFailuresNotice";
import { btn } from "@/components/admin/ui";
import {
  buildResilientPhotoZip,
  createAdminPhotoFetchLoader,
  formatPartialPhotoZipToast,
} from "@/lib/admin-photo-zip";
import type { NormalizedRect } from "@/lib/blur-rects";
import { isFramedCardUrl, type CoverFrame } from "@/lib/cover-frame";
import { downloadAttachment } from "@/lib/download-attachment";
import { adminStorageJpgPath, archivePhotoFilename } from "@/lib/photo-archive";
import {
  photoUploadProgressLabel,
  summarizePhotoUploads,
  type PhotoUploadJobState,
} from "@/lib/photo-upload-jobs";
import { coverSrc } from "@/lib/stock-query";

const PlateBlurEditor = dynamic(
  () =>
    import("@/components/admin/PlateBlurEditor").then(
      (module) => module.PlateBlurEditor,
    ),
  { ssr: false },
);

const PhotoRotationEditor = dynamic(() => import("./PhotoRotationEditor"), { ssr: false });
const CoverFrameEditor = dynamic(() => import("./CoverFrameEditor"), { ssr: false });
const CoverPhotoGuide = dynamic(() => import("./CoverPhotoGuide").then(module => module.CoverPhotoGuide));

type LocalPhotoJob = PhotoUploadJobState & { file: File; photo?: PhotoItem };

export type PhotoItem = {
  id: string;
  url: string;
  thumbnailUrl?: string | null;
};

const ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif";

function isImageFile(file: File) {
  if (file.type) {
    const type = file.type.toLowerCase();
    if (
      type === "image/jpeg" ||
      type === "image/png" ||
      type === "image/webp" ||
      type === "image/gif" ||
      type === "image/heic" ||
      type === "image/heif"
    ) {
      return true;
    }
  }
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
}

export function createPhotoId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `photo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Fotos já salvas mantêm o id do banco (o servidor usa o id para preservar vínculos); sem id, nasce um id local. */
export function photosFromRecords(
  photos: Array<{
    id?: string;
    url: string;
    thumbnailUrl?: string | null;
  }>,
): PhotoItem[] {
  return photos.map((photo) => ({
    id: photo.id || createPhotoId(),
    url: photo.url,
    thumbnailUrl: photo.thumbnailUrl ?? null,
  }));
}

/**
 * Contrato do campo `photoUrls`: `{ id, url, thumbnailUrl }` por foto, na ordem da galeria.
 * Ids de fotos novas são locais (uuid); o servidor trata id desconhecido como foto nova.
 */
export function serializePhotos(photos: PhotoItem[]) {
  return JSON.stringify(
    photos.map((photo) => ({
      id: photo.id,
      url: photo.url,
      thumbnailUrl: photo.thumbnailUrl ?? null,
    })),
  );
}

/**
 * Rascunho de veículo existente: devolve às fotos o id salvo no banco quando a URL é a mesma,
 * para o rascunho não "recriar" fotos que já têm vínculos (Verificado). Fotos sem id viram locais.
 */
export function reconcileDraftPhotos(
  draft: Array<Partial<PhotoItem> & { url: string }>,
  saved: PhotoItem[],
): PhotoItem[] {
  const savedIds = new Set(saved.map((photo) => photo.id));
  const usedIds = new Set<string>();
  return draft.map((photo) => {
    let id = photo.id && savedIds.has(photo.id) && !usedIds.has(photo.id) ? photo.id : "";
    if (!id) {
      const match = saved.find((item) => item.url === photo.url && !usedIds.has(item.id));
      id = match?.id ?? (photo.id && !savedIds.has(photo.id) ? photo.id : createPhotoId());
    }
    usedIds.add(id);
    return { id, url: photo.url, thumbnailUrl: photo.thumbnailUrl ?? null };
  });
}

export function photosFromUrls(urls: string[]): PhotoItem[] {
  return urls.map((url) => ({
    id: createPhotoId(),
    url,
    thumbnailUrl: null,
  }));
}

/**
 * Upload por arrastar/clicar + reorganização das fotos por drag-and-drop
 * (setas e “capa” ficam como atalho no desktop/mobile).
 */
/** Aviso discreto quando a nova miniatura perdeu o enquadramento escolhido (girar, ou borrar sem capa nova). */
function resetFrameNotice(before: string | null | undefined, after: string | null | undefined) {
  return isFramedCardUrl(before) && !isFramedCardUrl(after)
    ? { description: "O enquadramento da capa voltou ao automático. Se quiser, ajuste de novo em “Capa no card”." }
    : undefined;
}

export function VehiclePhotoManager({
  photos,
  queueKey,
  onChange,
  onUploadingChange,
  listing,
}: {
  photos: PhotoItem[];
  queueKey: string;
  onChange: (
    next: PhotoItem[] | ((current: PhotoItem[]) => PhotoItem[]),
  ) => void;
  onUploadingChange?: (uploading: boolean) => void;
  listing?: { brand: string; model: string; year: number };
}) {
  const [jobs, setJobs] = useState<LocalPhotoJob[]>([]);
  const waiting = useRef<LocalPhotoJob[]>([]);
  const running = useRef(false);
  const mounted = useRef(true);
  const [queueReady, setQueueReady] = useState(false);
  const storageWarning = useRef(false);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  useEffect(() => {
    mounted.current = true;
    photoQueueStorage(queueKey)
      .then((saved) => {
        if (!mounted.current) return;
        if (saved?.jobs?.length) {
          const recovered = saved.jobs as LocalPhotoJob[];
          setJobs(
            recovered.map((job) =>
              job.status === "done"
                ? job
                : {
                    ...job,
                    status: "error",
                    error:
                      "Envio interrompido. Toque em Reenviar para retomar.",
                  },
            ),
          );
          const successes = recovered.flatMap((job) =>
            job.photo ? [job.photo] : [],
          );
          if (successes.length)
            changeRef.current((current) => {
              const urls = new Set(current.map((p) => p.url));
              return [...current, ...successes.filter((p) => !urls.has(p.url))];
            });
        }
        setQueueReady(true);
      })
      .catch(() => {
        if (mounted.current) {
          setQueueReady(true);
          toast.error(
            "Não foi possível guardar a fila neste navegador. Mantenha a tela aberta durante os envios.",
          );
        }
      });
    return () => {
      mounted.current = false;
    };
  }, [queueKey]);
  useEffect(() => {
    if (!queueReady) return;
    // Não conserva os originais de envios concluídos nem ressuscita fotos removidas.
    const currentPhotos = new Map(photos.map((photo) => [photo.id, photo]));
    const recoverable = jobs
      .filter((job) => job.status !== "done" || currentPhotos.has(job.id))
      .map((job) =>
        job.status === "done"
          ? {
              ...job,
              file: new File([], job.name),
              photo: currentPhotos.get(job.id),
            }
          : job,
      );
    void photoQueueStorage(queueKey, recoverable).catch(() => {
      if (!storageWarning.current) {
        storageWarning.current = true;
        toast.error(
          "Não foi possível guardar a fila neste aparelho. Guarde o rascunho e mantenha a tela aberta durante os envios.",
        );
      }
    });
  }, [jobs, photos, queueReady, queueKey]);
  const [rotationId, setRotationId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [blurring, setBlurring] = useState(false);
  const [framingOpen, setFramingOpen] = useState(false);
  const [framing, setFraming] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [blurredIds, setBlurredIds] = useState<Set<string>>(() => new Set());
  const [fileDragging, setFileDragging] = useState(false);
  const fileDragDepth = useRef(0);
  const [removeIndex, setRemoveIndex] = useState<number | null>(null);
  const [zipPending, setZipPending] = useState(false);
  const [zipNotice, setZipNotice] = useState<PhotoZipNoticeState | null>(null);
  const [downloadId, setDownloadId] = useState<string | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);

  const summary = summarizePhotoUploads(jobs);
  const inFlight = summary.uploading > 0 || summary.queued > 0;
  const pendingSkeletons = summary.uploading + summary.queued;

  useEffect(() => {
    onUploadingChange?.(inFlight || blurring || rotating || framing);
  }, [inFlight, blurring, rotating, framing, onUploadingChange]);

  function patchJob(id: string, patch: Partial<LocalPhotoJob>) {
    setJobs((current) =>
      current.map((job) => (job.id === id ? { ...job, ...patch } : job)),
    );
  }

  async function runJobs(batch: LocalPhotoJob[]) {
    waiting.current.push(...batch);
    if (running.current) return;
    running.current = true;
    try {
      const { uploadImageDirect } = await import("@/lib/upload-image-direct");
      // Uma imagem por vez limita memória de decodificação em aparelhos modestos.
      while (waiting.current.length && mounted.current) {
        const job = waiting.current.shift()!;
        patchJob(job.id, { status: "uploading", error: undefined });
        try {
          const result = await uploadImageDirect(job.file, {
            master: true,
            id: job.id,
          });
          const photo = { id: job.id, ...result };
          changeRef.current((current) =>
            current.some((p) => p.url === photo.url)
              ? current
              : [...current, photo],
          );
          patchJob(job.id, { status: "done", photo });
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : `Falha ao enviar ${job.name}.`;
          patchJob(job.id, { status: "error", error: message });
          toast.error(message);
        }
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível iniciar o envio.";
      setJobs((current) =>
        current.map((job) =>
          job.status === "queued"
            ? { ...job, status: "error", error: message }
            : job,
        ),
      );
      waiting.current = [];
    } finally {
      running.current = false;
    }
  }

  function cancelWaiting() {
    const ids = new Set(waiting.current.map((job) => job.id));
    waiting.current = [];
    setJobs((current) =>
      current.map((job) =>
        ids.has(job.id)
          ? {
              ...job,
              status: "error",
              error: "Envio pausado. Reenvie quando quiser.",
            }
          : job,
      ),
    );
  }

  async function downloadAllPhotos() {
    if (zipPending || photos.length === 0) return;
    setZipPending(true);
    setZipNotice(null);
    const vehicle = {
      brand: listing?.brand ?? "",
      model: listing?.model ?? "",
      year:
        listing?.year && listing.year > 1900
          ? listing.year
          : new Date().getFullYear(),
    };
    try {
      // A ordem atual inclui fotos ainda não salvas e reordenações da edição.
      const result = await buildResilientPhotoZip({
        vehicle,
        photos,
        loadPhoto: createAdminPhotoFetchLoader(fetch),
        retries: 1,
        timeoutMs: 12_000,
      });

      if (!result.ok) {
        setZipNotice({
          downloadedCount: 0,
          totalCount: result.totalCount,
          failures: result.failures,
          errorMessage: result.error,
        });
        toast.error(result.error);
        return;
      }

      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(result.zip)], { type: "application/zip" }),
      );
      try {
        await downloadAttachment(url, result.zipFilename);
      } finally {
        URL.revokeObjectURL(url);
      }

      if (result.failures.length > 0) {
        setZipNotice({
          downloadedCount: result.downloadedCount,
          totalCount: result.totalCount,
          failures: result.failures,
        });
        toast.warning(
          formatPartialPhotoZipToast({
            downloadedCount: result.downloadedCount,
            totalCount: result.totalCount,
            failures: result.failures,
          }),
        );
      } else {
        toast.success("ZIP com todas as fotos em ordem baixado.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no download.");
    } finally {
      setZipPending(false);
    }
  }

  async function downloadPhoto(photo: PhotoItem, index: number) {
    if (downloadId || !photo.url) return;
    const filename = archivePhotoFilename({
      brand: listing?.brand ?? "",
      model: listing?.model ?? "",
      year:
        listing?.year && listing.year > 1900
          ? listing.year
          : new Date().getFullYear(),
      index: index + 1,
      url: photo.url,
    });
    setDownloadId(photo.id);
    try {
      await downloadAttachment(
        adminStorageJpgPath(photo.url, filename),
        filename,
      );
      toast.success("JPG em alta baixado.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Falha no download.",
      );
    } finally {
      setDownloadId(null);
    }
  }

  async function uploadFiles(files: FileList | File[] | null) {
    const selected = files ? Array.from(files) : [];
    const invalidType = selected.filter((file) => !isImageFile(file));
    if (invalidType.length > 0) {
      toast.error("Envie apenas imagens JPG, PNG, WEBP, GIF, HEIC ou HEIF.");
    }
    const list = selected.filter(isImageFile);
    if (list.length === 0) {
      return;
    }

    const nextJobs: LocalPhotoJob[] = list.map((file) => ({
      id: `${Date.now()}-${crypto.randomUUID()}`,
      name: file.name,
      status: "queued",
      file,
    }));
    setJobs((current) => [...current, ...nextJobs]);
    await runJobs(nextJobs);
  }

  async function retryJobs(failed: LocalPhotoJob[]) {
    if (failed.length === 0 || inFlight) return;
    setJobs((current) =>
      current.map((job) =>
        failed.some((item) => item.id === job.id)
          ? { ...job, status: "queued", error: undefined }
          : job,
      ),
    );
    await runJobs(
      failed.map((job) => ({ ...job, status: "queued", error: undefined })),
    );
  }

  function reorder(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= photos.length) return;
    const next = [...photos];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    onChange(next);
  }

  function movePhoto(index: number, direction: -1 | 1) {
    reorder(index, index + direction);
  }

  function makeCover(index: number) {
    if (index === 0) return;
    reorder(index, 0);
  }

  function removePhoto(index: number) {
    onChange(photos.filter((_, i) => i !== index));
  }

  function confirmRemovePhoto() {
    if (removeIndex == null) return;
    removePhoto(removeIndex);
    setRemoveIndex(null);
  }

  const editingPhoto = photos.find((photo) => photo.id === editingId) ?? null;
  const actionsIndex = photos.findIndex((photo) => photo.id === actionsId);
  const actionsPhoto = actionsIndex >= 0 ? photos[actionsIndex] : null;

  async function applyPlateBlur(rects: NormalizedRect[]) {
    if (!editingPhoto || blurring) return;
    const photoId = editingPhoto.id;
    const currentUrl = editingPhoto.url;
    setBlurring(true);
    try {
      const response = await fetch("/api/upload/blur-region", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: currentUrl,
          rects,
          thumbnailUrl: editingPhoto.thumbnailUrl ?? null,
        }),
      });
      const data = (await response.json()) as {
        url?: string;
        thumbnailUrl?: string | null;
        error?: string;
      };
      if (!response.ok || !data.url) {
        throw new Error(data.error || "Não foi possível borrar a região.");
      }
      onChange((current) =>
        current.map((photo) =>
          photo.id === photoId
            ? {
                ...photo,
                url: data.url as string,
                // Sem card novo, cai no recorte da foto borrada — nunca no
                // card antigo, que ainda mostra a placa.
                thumbnailUrl: data.thumbnailUrl ?? null,
              }
            : photo,
        ),
      );
      setBlurredIds((current) => {
        const next = new Set(current);
        next.add(photoId);
        return next;
      });
      toast.success("Região borrada. Salve o anúncio para publicar.", resetFrameNotice(editingPhoto.thumbnailUrl, data.thumbnailUrl));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível borrar a região.",
      );
    } finally {
      setBlurring(false);
    }
  }

  const rotationPhoto = photos.find(photo => photo.id === rotationId) ?? null;
  async function applyRotation(operation: { degrees: number } | { restore: true }) {
    if (!rotationPhoto || rotating) return;
    const { id, url } = rotationPhoto;
    setRotating(true);
    try {
      const response = await fetch("/api/upload/rotate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, ...operation }) });
      const result = await response.json();
      if (!response.ok || typeof result.url !== "string") throw new Error(result.error || "Não foi possível girar a foto.");
      onChange(current => current.map(photo => photo.id === id && photo.url === url ? { ...photo, url: result.url, thumbnailUrl: result.thumbnailUrl ?? null } : photo));
      setRotationId(null);
      toast.success("Foto ajustada. Salve o anúncio para publicar.", resetFrameNotice(rotationPhoto.thumbnailUrl, result.thumbnailUrl));
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível girar a foto."); }
    finally { setRotating(false); }
  }

  const coverPhoto = photos[0] ?? null;
  async function applyCoverFrame(frame: CoverFrame) {
    if (!coverPhoto || framing) return;
    const { id, url } = coverPhoto;
    setFraming(true);
    try {
      const response = await fetch("/api/upload/cover-frame", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, frame }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.thumbnailUrl !== "string") throw new Error(result.error || "Não foi possível salvar o enquadramento.");
      onChange(current => current.map(photo => photo.id === id && photo.url === url ? { ...photo, thumbnailUrl: result.thumbnailUrl } : photo));
      setFramingOpen(false);
      toast.success("Capa enquadrada. Salve o anúncio para publicar.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível salvar o enquadramento."); }
    finally { setFraming(false); }
  }

  function hasFiles(event: React.DragEvent) {
    return Array.from(event.dataTransfer.types).includes("Files");
  }

  return (
    <div
      onDragEnter={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        fileDragDepth.current += 1;
        setFileDragging(true);
      }}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
        if (fileDragDepth.current === 0) setFileDragging(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        fileDragDepth.current = 0;
        setFileDragging(false);
        void uploadFiles(event.dataTransfer.files);
      }}
    >
      <div
        className={`relative border border-dashed px-4 py-5 text-center transition sm:px-6 sm:py-8 ${
          fileDragging
            ? "border-brand bg-brand/10"
            : "border-white/15 hover:border-brand/50"
        }`}
      >
        <label className="flex min-h-[44px] cursor-pointer flex-col items-center justify-center touch-manipulation">
          <IconImage className="h-7 w-7 text-white/25 sm:h-8 sm:w-8" />
          <p className="mt-2 text-sm text-cream sm:mt-3">
            {inFlight ? (
              photoUploadProgressLabel(jobs)
            ) : fileDragging ? (
              "Solte as fotos para enviar"
            ) : (
              <>
                <span className="lg:hidden">Toque para adicionar fotos</span>
                <span className="hidden lg:inline">
                  Arraste as fotos aqui ou clique para escolher
                </span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-muted">
            JPG, PNG, WEBP, GIF, HEIC e HEIF. As fotos são preparadas
            automaticamente para envio. A foto aparece assim que o
            envio termina. A placa é borrada somente na área que você marcar.
          </p>
          <p className="mt-2 hidden text-xs text-muted/80 sm:block">
            Espere o envio ou o borrão terminar antes de salvar o anúncio.
          </p>
          <input
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            disabled={!queueReady}
            onChange={(event) => {
              void uploadFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </label>
      </div>

      {jobs.length > 0 ? (
        <div className="mt-3 space-y-2" aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-cream">
              {photoUploadProgressLabel(jobs)}
            </p>
            {summary.hasFailures && !inFlight ? (
              <button
                type="button"
                onClick={() =>
                  void retryJobs(jobs.filter((job) => job.status === "error"))
                }
                className={btn.outline}
              >
                Tentar de novo
              </button>
            ) : null}
          </div>
          {summary.queued > 0 ? (
            <button type="button" onClick={cancelWaiting} className={btn.ghost}>
              Pausar fotos na fila
            </button>
          ) : null}
          <div className="h-1.5 overflow-hidden bg-white/10">
            <div
              role="progressbar"
              aria-label="Progresso do envio das fotos"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.percent}
              aria-valuetext={photoUploadProgressLabel(jobs)}
              className="h-full bg-brand transition-[width]"
              style={{
                width: `${Math.max(summary.percent, inFlight ? 8 : 0)}%`,
              }}
            />
          </div>
          {summary.hasFailures ? (
            <ul className="space-y-1 text-xs text-muted">
              {summary.failed.map((job) => (
                <li
                  key={job.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="min-w-0 text-red-400 leading-relaxed">
                    {job.name}
                    {job.error ? ` — ${job.error}` : ""}
                  </span>
                  {!inFlight ? (
                    <button
                      type="button"
                      onClick={() =>
                        void retryJobs(
                          jobs.filter((item) => item.id === job.id),
                        )
                      }
                      className="shrink-0 text-xs uppercase tracking-wider text-cream underline-offset-2 hover:underline"
                    >
                      Reenviar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {pendingSkeletons > 0 ? (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: pendingSkeletons }).map((_, index) => (
            <li key={index} className="skeleton aspect-[4/3]" />
          ))}
        </ul>
      ) : null}

      {photos.length === 0 && !inFlight ? (
        <p className="mt-4 text-sm text-muted">
          Nenhuma foto adicionada. Anúncios com fotos recebem muito mais
          contato.
        </p>
      ) : photos.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => void downloadAllPhotos()}
            disabled={zipPending || inFlight || blurring || rotating || framing}
            className={`${btn.outline} mb-4 w-full sm:w-auto`}
          >
            <IconDownload className="h-4 w-4" />
            {zipPending ? "Montando ZIP…" : "Baixar todas as fotos em ordem (ZIP)"}
          </button>
          <PhotoZipFailuresNotice
            notice={zipNotice}
            onDismiss={() => setZipNotice(null)}
            className="mb-4"
          />
          <CoverPhotoGuide photos={photos} disabled={inFlight || blurring || rotating || framing} onCover={makeCover} onFrame={() => setFramingOpen(true)} />
          <details className="mt-4 text-sm text-muted">
            <summary className="cursor-pointer py-1 touch-manipulation">
              A 1ª foto é a capa.{" "}
              <span className="lg:hidden">
                Use as setas, Definir como capa ou a alça ⠿ para organizar. Toque em ⋯ para girar, baixar ou remover.
              </span>
              <span className="hidden lg:inline">
                Arraste pela alça ⠿ para reorganizar.
              </span>{" "}
              <span className="text-cream underline underline-offset-2">
                Como funciona
              </span>
            </summary>
            <p className="mt-2 leading-relaxed">
              Em <strong>Borrar placa</strong>, marque o retângulo e salve o
              anúncio. <strong>Baixar JPG em alta</strong> usa a melhor
              qualidade guardada: fotos novas usam o original privado (até
              3840px); o estoque antigo usa a galeria inteira, sem reduzir de
              novo. A página pública continua em WebP e não oferece download.
              Segurar a foto aqui também baixa o JPG em alta.
            </p>
          </details>
          {blurredIds.size > 0 && !blurring ? (
            <p className="mt-3 border border-brand-orange/40 bg-brand-orange/10 px-3 py-2 text-sm text-cream">
              Região borracha. <strong>Salve o anúncio</strong> para publicar a
              foto nova no site.
            </p>
          ) : null}
          <PhotoGrid
            ids={photos.map((photo) => photo.id)}
            onReorder={reorder}
            disabled={inFlight || blurring || rotating || framing}
          >
            {(index) => {
              const photo = photos[index];
              return (
                <div
                  onContextMenu={(event) => {
                    const target = event.target as HTMLElement | null;
                    if (target?.closest("button, a")) return;
                    event.preventDefault();
                    void downloadPhoto(photo, index);
                  }}
                >
                  <div className="relative aspect-[4/3] bg-asphalt">
                    <VehicleImage
                      src={coverSrc([photo])}
                      alt={`Foto ${index + 1} do veículo`}
                      fill
                      className="pointer-events-none object-cover [-webkit-touch-callout:none]"
                      sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-asphalt px-2 py-1.5">
                  <span className="flex items-center gap-1 text-cream">
                    <span className="font-display text-xs font-semibold tabular-nums">
                      {index + 1}
                    </span>
                  </span>

                  {index === 0 ? (
                    <span className="bg-brand px-2 py-0.5 font-display text-xs font-semibold uppercase tracking-wider text-white">
                      Capa
                    </span>
                  ) : null}
                  </div>

                  {index > 0 ? (
                    <button
                      type="button"
                      disabled={inFlight || blurring || rotating || framing}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        makeCover(index);
                      }}
                      className="flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-white/10 bg-asphalt px-2 font-display text-xs font-semibold uppercase tracking-wider text-cream transition hover:bg-white/10 touch-manipulation disabled:opacity-40 lg:hidden"
                    >
                      <IconStar className="h-4 w-4 text-brand" />
                      Definir como capa
                    </button>
                  ) : null}

                  <div className="grid grid-cols-2 border-t border-white/10 bg-asphalt lg:hidden">
                    <button
                      type="button"
                      aria-label="Mover para trás"
                      title="Mover para trás"
                      disabled={
                        index === 0 || inFlight || blurring || rotating || framing
                      }
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        movePhoto(index, -1);
                      }}
                      className="inline-flex min-h-11 items-center justify-center border-r border-white/10 text-cream transition hover:bg-white/10 touch-manipulation disabled:opacity-30"
                    >
                      <IconArrowUp className="h-4 w-4 -rotate-90" />
                    </button>
                    <button
                      type="button"
                      aria-label="Mover para frente"
                      title="Mover para frente"
                      disabled={
                        index === photos.length - 1 ||
                        inFlight ||
                        blurring ||
                        rotating ||
                        framing
                      }
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        movePhoto(index, 1);
                      }}
                      className="inline-flex min-h-11 items-center justify-center text-cream transition hover:bg-white/10 touch-manipulation disabled:opacity-30"
                    >
                      <IconArrowDown className="h-4 w-4 -rotate-90" />
                    </button>
                  </div>

                  <div className="flex items-stretch border-t border-white/10 bg-asphalt lg:hidden">
                    <button
                      type="button"
                      disabled={blurring || inFlight || rotating}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setEditingId(photo.id);
                      }}
                      className="min-h-11 min-w-0 flex-1 px-1.5 text-center font-display text-xs font-semibold uppercase tracking-wider text-cream touch-manipulation disabled:opacity-60"
                      title="Marcar a placa com um retângulo e borrar só essa área"
                    >
                      {blurring && editingId === photo.id
                        ? "Borrando…"
                        : blurredIds.has(photo.id)
                          ? "Borrar de novo"
                          : "Borrar placa"}
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setActionsId(photo.id);
                      }}
                      aria-label={`Mais ações da foto ${index + 1}`}
                      aria-haspopup="dialog"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center border-l border-white/10 text-cream touch-manipulation"
                    >
                      <IconMore className="h-5 w-5" />
                    </button>
                  </div>

                  <button type="button" disabled={blurring || inFlight || rotating} onClick={() => setRotationId(photo.id)} className="hidden min-h-11 w-full items-center bg-asphalt px-2 text-xs text-cream disabled:opacity-50 lg:flex">Girar foto</button>
                  <div className="hidden items-stretch gap-1 bg-asphalt px-1.5 lg:flex">
                    <button
                      type="button"
                      disabled={blurring || inFlight || rotating}
                      onMouseDown={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setEditingId(photo.id);
                      }}
                      className="min-h-11 flex-1 bg-asphalt/90 px-1.5 text-center font-display text-xs font-semibold uppercase tracking-wider text-cream touch-manipulation disabled:opacity-80"
                      title="Marcar a placa com um retângulo e borrar só essa área"
                    >
                      {blurring && editingId === photo.id
                        ? "Borrando…"
                        : blurredIds.has(photo.id)
                          ? "Borrar de novo"
                          : "Borrar placa"}
                    </button>
                    <button
                      type="button"
                      disabled={downloadId === photo.id}
                      onMouseDown={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void downloadPhoto(photo, index);
                      }}
                      className="inline-flex h-11 shrink-0 items-center gap-1 bg-asphalt/90 px-2 text-cream touch-manipulation disabled:opacity-60"
                      title="Baixar JPG em alta qualidade"
                      aria-label={`Baixar foto ${index + 1} em JPG de alta qualidade`}
                    >
                      <IconDownload className="h-4 w-4" />
                      <span className="font-display text-xs font-semibold uppercase tracking-wider">
                        {downloadId === photo.id ? "…" : "Alta"}
                      </span>
                    </button>
                  </div>

                  <div className="hidden items-center justify-between gap-1 bg-asphalt px-1.5 py-1.5 lg:flex">
                    <div className="flex gap-0.5">
                      <PhotoAction
                        label="Mover para trás"
                        disabled={index === 0}
                        onClick={() => movePhoto(index, -1)}
                      >
                        <IconArrowUp className="h-4 w-4 -rotate-90" />
                      </PhotoAction>
                      <PhotoAction
                        label="Mover para frente"
                        disabled={index === photos.length - 1}
                        onClick={() => movePhoto(index, 1)}
                      >
                        <IconArrowDown className="h-4 w-4 -rotate-90" />
                      </PhotoAction>
                      <PhotoAction
                        label="Definir como capa"
                        disabled={index === 0}
                        onClick={() => makeCover(index)}
                      >
                        <IconStar className="h-4 w-4" />
                      </PhotoAction>
                    </div>
                    <PhotoAction
                      label="Remover foto"
                      danger
                      onClick={() => setRemoveIndex(index)}
                    >
                      <IconTrash className="h-4 w-4" />
                    </PhotoAction>
                  </div>
                </div>
              );
            }}
          </PhotoGrid>
        </>
      ) : null}

      <ActionSheet
        open={actionsPhoto !== null}
        title={
          actionsPhoto
            ? `Foto ${actionsIndex + 1} de ${photos.length}${actionsIndex === 0 ? " · capa" : ""}`
            : "Foto"
        }
        subtitle="Mover segue aberto para ajustar a ordem"
        media={
          actionsPhoto ? (
            <span className="relative block h-12 w-16 shrink-0 overflow-hidden bg-asphalt">
              <VehicleImage
                src={coverSrc([actionsPhoto])}
                alt=""
                fill
                sizes="64px"
                className="object-cover"
              />
            </span>
          ) : null
        }
        onClose={() => setActionsId(null)}
      >
        {actionsPhoto ? (
          <>
            <ActionSheetButton
              icon={<IconEye className="h-4 w-4" />}
              label={
                blurredIds.has(actionsPhoto.id)
                  ? "Borrar de novo"
                  : "Borrar placa"
              }
              hint="Marque o retângulo sobre a placa"
              disabled={blurring || inFlight || rotating}
              onClick={() => {
                setEditingId(actionsPhoto.id);
                setActionsId(null);
              }}
            />
            <ActionSheetButton
              icon={<IconImage className="h-4 w-4" />}
              label="Girar foto"
              hint="Confira o giro e recupere a versão anterior"
              disabled={blurring || inFlight || rotating}
              onClick={() => { setRotationId(actionsPhoto.id); setActionsId(null); }}
            />
            <ActionSheetButton
              icon={<IconDownload className="h-4 w-4" />}
              label={
                downloadId === actionsPhoto.id
                  ? "Baixando…"
                  : "Baixar JPG em alta"
              }
              hint="Só no painel · o site segue em WebP"
              disabled={downloadId !== null}
              onClick={() => void downloadPhoto(actionsPhoto, actionsIndex)}
            />
            <ActionSheetButton
              icon={<IconStar className="h-4 w-4" />}
              label="Definir como capa"
              disabled={actionsIndex === 0}
              onClick={() => {
                makeCover(actionsIndex);
                setActionsId(null);
              }}
            />
            <div className="grid grid-cols-2 border-y border-white/10">
              <ActionSheetButton
                icon={<IconArrowUp className="h-4 w-4 -rotate-90" />}
                label="Para trás"
                disabled={actionsIndex === 0}
                onClick={() => movePhoto(actionsIndex, -1)}
              />
              <ActionSheetButton
                icon={<IconArrowDown className="h-4 w-4 -rotate-90" />}
                label="Para frente"
                disabled={actionsIndex === photos.length - 1}
                onClick={() => movePhoto(actionsIndex, 1)}
              />
            </div>
            <ActionSheetButton
              icon={<IconTrash className="h-4 w-4" />}
              label="Remover foto"
              tone="danger"
              onClick={() => {
                setRemoveIndex(actionsIndex);
                setActionsId(null);
              }}
            />
          </>
        ) : null}
      </ActionSheet>

      {framingOpen && coverPhoto ? <CoverFrameEditor key={`${coverPhoto.id}:${coverPhoto.url}`} url={coverPhoto.url} thumbnailUrl={coverPhoto.thumbnailUrl} applying={framing} onClose={() => { if (!framing) setFramingOpen(false); }} onApply={frame => { void applyCoverFrame(frame); }} /> : null}
      {rotationPhoto ? <PhotoRotationEditor key={rotationPhoto.url} url={rotationPhoto.url} applying={rotating} onClose={() => { if (!rotating) setRotationId(null); }} onApply={operation => { void applyRotation(operation); }} /> : null}

      {editingPhoto ? (
        <PlateBlurEditor
          open
          imageUrl={editingPhoto.url}
          applying={blurring}
          blurred={blurredIds.has(editingPhoto.id)}
          onClose={() => {
            if (!blurring) setEditingId(null);
          }}
          onApply={(rects) => {
            void applyPlateBlur(rects);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removeIndex !== null}
        title="Remover foto"
        description="Tirar esta foto do anúncio? Ela some da galeria quando você salvar."
        confirmLabel="Remover foto"
        danger
        onCancel={() => setRemoveIndex(null)}
        onConfirm={confirmRemovePhoto}
      />
    </div>
  );
}

function PhotoAction({
  children,
  label,
  onClick,
  disabled = false,
  danger = false,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      onMouseDown={(event) => event.stopPropagation()}
      className={`inline-flex h-11 w-11 items-center justify-center transition disabled:opacity-30 touch-manipulation ${
        danger
          ? "text-red-400 hover:bg-brand/20 hover:text-cream"
          : "text-cream/80 hover:bg-white/10 hover:text-cream"
      }`}
    >
      {children}
    </button>
  );
}
