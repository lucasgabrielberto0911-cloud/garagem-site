"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { canPersistSaleDraft, resolveSaleDraftStatus, saleDraftFields } from "@/lib/sale-draft";
import { useUnsavedChangesWarning } from "./useUnsavedChangesWarning";

/** Reaproveita rascunhos privados do admin: sessão autenticada, versão e retenção de 24h. */
export function useSaleDraft(key: string, value: ReturnType<typeof saleDraftFields>, restore: (value: ReturnType<typeof saleDraftFields>) => void | Promise<void>) {
  const [ready, setReady] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [status, setStatus] = useState("Carregando rascunho…");
  const [pending, setPending] = useState(false);
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [closedState, setClosedState] = useState(false);
  const [saveError, setSaveError] = useState<{ snapshot: string; message: string } | null>(null);
  const version = useRef<string | null>(null);
  const saved = useRef("");
  const closed = useRef(false);
  const readyRef = useRef(false);
  const restoreFailedRef = useRef(false);
  const chain = useRef(Promise.resolve());
  const latest = useRef("");
  const json = JSON.stringify(saleDraftFields(value));
  const restoreFields = useEffectEvent(restore);

  useEffect(() => {
    let active = true;
    readyRef.current = false;
    restoreFailedRef.current = false;
    setRestoreFailed(false);
    setReady(false);
    setSavedJson(null);
    setSaveError(null);
    setStatus("Carregando rascunho…");
    fetch(`/api/admin/drafts?key=${encodeURIComponent(key)}`, { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error();
      const { draft } = await response.json();
      if (!active) return;
      if (draft?.payload?.fields) {
        const fields = saleDraftFields(draft.payload.fields);
        await restoreFields(fields);
        if (!active) return;
        version.current = draft.updatedAt;
        const fieldsJson = JSON.stringify(fields);
        saved.current = fieldsJson;
        setSavedJson(fieldsJson);
        setStatus("Rascunho recuperado. Confira os dados antes de concluir.");
      } else {
        saved.current = "";
        setSavedJson(null);
        setStatus("O preenchimento será guardado por 24 horas, somente para seu usuário.");
      }
      readyRef.current = true;
      setReady(true);
    }).catch(() => {
      if (!active) return;
      readyRef.current = false;
      restoreFailedRef.current = true;
      setRestoreFailed(true);
      setStatus("Não foi possível recuperar o rascunho salvo. Tente novamente para preservar veículo e cliente selecionados.");
    });
    return () => { active = false; };
  }, [key, loadAttempt]);

  const persist = useCallback((snapshot: string) => {
    if (
      !canPersistSaleDraft({
        ready: readyRef.current,
        restoreFailed: restoreFailedRef.current,
        closed: closed.current,
        snapshot,
        saved: saved.current,
      })
    ) {
      return;
    }
    setPending(true);
    setSaveError(null);
    setStatus("Guardando rascunho…");
    chain.current = chain.current.catch(() => {}).then(async () => {
      if (
        !canPersistSaleDraft({
          ready: readyRef.current,
          restoreFailed: restoreFailedRef.current,
          closed: closed.current,
          snapshot,
          saved: saved.current,
        })
      ) {
        return;
      }
      const response = await fetch("/api/admin/drafts", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, payload: { fields: JSON.parse(snapshot) }, photoUrls: [], expectedUpdatedAt: version.current }) });
      if (!response.ok) throw new Error(response.status === 409 ? "O rascunho mudou em outra aba. Seu preenchimento continua nesta tela; confira a outra aba antes de sair." : "Não foi possível guardar. Seus dados continuam nesta tela; tente novamente antes de sair.");
      version.current = (await response.json()).updatedAt;
      saved.current = snapshot;
      setSavedJson(snapshot);
      setSaveError(null);
      if (latest.current === snapshot) { setPending(false); setStatus("Rascunho guardado por 24 horas, somente para seu usuário."); }
    }).catch((error) => {
      const message = error instanceof Error ? error.message : "Não foi possível guardar. Seus dados continuam nesta tela; tente novamente antes de sair.";
      setPending(true);
      setSaveError({ snapshot, message });
      setStatus(message);
    });
  }, [key]);

  useEffect(() => {
    if (!ready || closed.current) return;
    latest.current = json;
    if (!saved.current) {
      saved.current = json;
      setSavedJson(json);
      return;
    }
    if (json === saved.current) {
      setPending(false);
      return;
    }
    setPending(true);
    const timer = setTimeout(() => persist(json), 350);
    return () => clearTimeout(timer);
  }, [json, ready, persist]);

  useEffect(() => {
    const flush = () => persist(latest.current);
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [persist]);
  const dirty = ready && !closedState && savedJson !== null && json !== savedJson;
  useUnsavedChangesWarning(pending || dirty);

  async function clear() {
    closed.current = true;
    setClosedState(true);
    await chain.current;
    const response = await fetch(`/api/admin/drafts?key=${encodeURIComponent(key)}`, { method: "DELETE", keepalive: true });
    if (!response.ok) { closed.current = false; setClosedState(false); throw new Error("Não foi possível descartar o rascunho. Tente novamente."); }
    setPending(false);
  }
  /** Venda já registrada: encerra o autosave e solta o aviso de saída, mesmo que o rascunho antigo não tenha sido apagado. */
  function release() {
    closed.current = true;
    setClosedState(true);
    setPending(false);
  }
  const visibleStatus = resolveSaleDraftStatus({
    ready,
    restoreFailed,
    closed: closedState,
    json,
    savedJson,
    status,
    saveError,
  });
  return {
    ready,
    restoreFailed,
    status: visibleStatus,
    clear,
    release,
    retry: () => persist(json),
    retryRestore: () => setLoadAttempt((attempt) => attempt + 1),
  };
}
