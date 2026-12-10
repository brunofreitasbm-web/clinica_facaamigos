"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AssessmentForm } from "@/components/protocol-assessment-panel";
import type { ProtocolTabData } from "@/lib/protocol-assessments";
import { loadDraft, saveDraft } from "@/lib/offline-draft";
import { concludeEvaluation, markVisit, saveEntries, type EntryDraft } from "./actions";

const BATCH = 50;

export function EvaluationClient({
  visitId,
  patientId,
  open,
  concluded,
  arrived,
  left,
  protocolNames,
  protocol,
  serverScores,
  notes,
}: {
  visitId: string;
  patientId: string;
  open: boolean;
  concluded: boolean;
  arrived: boolean;
  left: boolean;
  protocolNames: { name: string; label: string }[];
  protocol: ProtocolTabData | null;
  serverScores: Record<string, number>;
  notes: { text: string; author: string }[];
}) {
  const router = useRouter();
  const draftKey = `naturalistica:${visitId}`;
  const queue = useRef<EntryDraft[]>([]);
  const sending = useRef(false);
  /** Tudo o que foi tocado nesta tela (null = limpo), para sobreviver à troca de protocolo. */
  const [edits, setEdits] = useState<Record<string, number | null>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [restored, setRestored] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [localNotes, setLocalNotes] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [switching, startSwitch] = useTransition();
  const [busy, startAction] = useTransition();

  const persist = useCallback(() => {
    setPendingCount(queue.current.length);
    void saveDraft(draftKey, queue.current);
  }, [draftKey]);

  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (queue.current.length > 0) {
        const batch = queue.current.slice(0, BATCH);
        const res = await saveEntries(visitId, batch);
        if (!res.success) {
          setSaveError(res.error);
          return;
        }
        queue.current = queue.current.slice(batch.length);
        setSaveError(null);
        persist();
      }
    } catch {
      setSaveError("Sem conexão.");
    } finally {
      sending.current = false;
    }
  }, [visitId, persist]);

  // Notas que ficaram presas (queda de internet, tela fechada) voltam e são reenviadas.
  useEffect(() => {
    void loadDraft<EntryDraft[]>(draftKey).then((saved) => {
      if (!saved?.length) return;
      queue.current = [...saved, ...queue.current];
      setEdits((cur) => ({
        ...Object.fromEntries(saved.flatMap((e) => (e.kind === "item" && e.itemId ? [[e.itemId, e.score]] : []))),
        ...cur,
      }));
      setPendingCount(queue.current.length);
      setRestored((n) => n + 1);
      void flush();
    });
    const retry = () => void flush();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [draftKey, flush]);

  function enqueue(entry: Pick<EntryDraft, "kind" | "itemId" | "score" | "text">) {
    queue.current = [
      ...queue.current,
      { ...entry, idempotencyKey: `${visitId}:${crypto.randomUUID()}`, savedAt: new Date().toISOString() },
    ];
    persist();
    void flush();
  }

  function run(fn: () => Promise<{ success: true } | { success: false; error: string }>) {
    setActionError(null);
    startAction(async () => {
      const res = await fn();
      if (!res.success) setActionError(res.error);
      else router.refresh();
    });
  }

  if (concluded) {
    return (
      <div className="card flex flex-col items-start gap-3">
        <p className="m-0 text-base font-semibold">Avaliação concluída.</p>
        <Link href="/terapeuta" className="btn btn-primary min-h-[48px]">
          Voltar ao Início
        </Link>
      </div>
    );
  }
  if (!open) {
    return <p className="card m-0 text-base">Esta visita não está aberta para avaliação hoje. Peça à Supervisão para remarcar.</p>;
  }

  const initialScores = { ...serverScores };
  for (const [itemId, score] of Object.entries(edits)) {
    if (score === null) delete initialScores[itemId];
    else initialScores[itemId] = score;
  }

  const primary = !arrived
    ? { label: "Marcar chegada", onClick: () => run(() => markVisit(visitId, "arrive")) }
    : !left
      ? { label: "Criança saiu", onClick: () => run(() => markVisit(visitId, "leave")) }
      : { label: "Concluir avaliação", onClick: () => setConfirming(true) };

  const allNotes = [...notes.map((n) => `${n.author}: ${n.text}`), ...localNotes];

  function submitNote() {
    const text = note.trim();
    if (!text) return;
    setLocalNotes((cur) => [...cur, text]);
    setNote("");
    enqueue({ kind: "evolution", itemId: null, score: null, text });
  }

  const statusContent = (
    <span role="status" className="text-sm text-ink-soft">
      {pendingCount === 0 ? (
        "Tudo salvo"
      ) : saveError ? (
        <>
          <strong className="text-status-negative-text">
            {pendingCount} sem salvar. {saveError}
          </strong>{" "}
          <button type="button" className="btn btn-secondary min-h-[44px] lg:min-h-[34px]" onClick={() => void flush()}>
            Tentar de novo
          </button>
        </>
      ) : (
        "Salvando…"
      )}
    </span>
  );

  const actionControls = (
    <>
      {actionError && (
        <p role="alert" className="m-0 text-sm font-semibold text-status-negative-text">
          {actionError}
        </p>
      )}
      {confirming ? (
        <>
          <p className="m-0 text-sm text-ink">
            Concluir encerra a avaliação e cancela as visitas que faltam. Se ainda houver outra visita, só volte ao Início: as notas
            já estão salvas.
          </p>
          <div className="flex justify-end gap-3">
            <button type="button" className="btn btn-secondary min-h-[48px] lg:min-h-[40px]" disabled={busy} onClick={() => setConfirming(false)}>
              Voltar
            </button>
            <button
              type="button"
              className="btn btn-primary min-h-[48px] lg:min-h-[40px]"
              disabled={busy || pendingCount > 0}
              onClick={() => run(() => concludeEvaluation(visitId))}
            >
              {busy ? "Concluindo…" : "Concluir avaliação"}
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {statusContent}
          <button
            type="button"
            className="btn btn-primary min-h-[48px] px-6 lg:min-h-[40px]"
            // Concluir com nota presa no tablet perderia a nota.
            disabled={busy || (left && pendingCount > 0)}
            onClick={primary.onClick}
          >
            {busy ? "Salvando…" : primary.label}
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      {!arrived ? (
        <div className="card flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <p className="m-0 text-base">Quando a criança chegar, toque em &ldquo;Marcar chegada&rdquo; para começar.</p>
          <button
            type="button"
            className="btn btn-primary hidden min-h-[40px] shrink-0 px-6 lg:inline-flex"
            disabled={busy}
            onClick={primary.onClick}
          >
            {busy ? "Salvando…" : primary.label}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            <div role="group" aria-label="Protocolo a aplicar" className="flex flex-wrap gap-2">
              {protocolNames.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  aria-pressed={p.name === protocol?.name}
                  disabled={switching}
                  onClick={() => startSwitch(() => router.replace(`?protocolo=${p.name}`, { scroll: false }))}
                  className={`min-h-[48px] touch-manipulation rounded-full border px-5 text-sm font-semibold lg:min-h-[36px] lg:px-4 ${
                    p.name === protocol?.name ? "border-accent bg-accent text-white" : "border-paper-line-strong bg-paper text-ink hover:border-ink-soft"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {protocolNames.length === 0 ? (
              <p className="card m-0 text-base">Nenhum protocolo ativo. Peça ao gestor para ativar em Cadastros → Protocolos.</p>
            ) : !protocol ? (
              <p className="m-0 text-base text-ink-faint">Escolha um protocolo. Você pode aplicar mais de um.</p>
            ) : (
              <div className={switching ? "opacity-50" : undefined} aria-busy={switching}>
                <AssessmentForm
                  key={`${protocol.id}:${restored}`}
                  patientId={patientId}
                  protocol={protocol}
                  autosave={{
                    initialScores,
                    onScore: (itemId, score) => {
                      setEdits((cur) => ({ ...cur, [itemId]: score }));
                      enqueue({ kind: "item", itemId, score, text: null });
                    },
                  }}
                />
              </div>
            )}
          </div>

          <aside className="flex flex-col gap-4 lg:sticky lg:top-[68px]">
            <div className="hidden flex-col gap-3 rounded-xl border border-paper-line-strong bg-paper p-4 shadow-xs lg:flex">
              {actionControls}
            </div>

            <section className="flex flex-col gap-2.5 lg:rounded-xl lg:border lg:border-paper-line-strong lg:bg-paper lg:p-4 lg:shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="anotacao" className="text-sm font-semibold text-ink">
                  Anotação da visita
                </label>
                {allNotes.length > 0 && (
                  <span className="rounded-full bg-paper-line px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
                    {allNotes.length}
                  </span>
                )}
              </div>
              {allNotes.length > 0 && (
                <div className="flex flex-col gap-2 lg:max-h-52 lg:overflow-y-auto lg:pr-1">
                  {allNotes.map((text, i) => (
                    <p key={i} className="m-0 rounded-lg border border-paper-line bg-paper-surface/50 p-2.5 text-sm leading-snug">
                      {text}
                    </p>
                  ))}
                </div>
              )}
              <textarea
                id="anotacao"
                className="input min-h-24 text-sm"
                maxLength={4000}
                placeholder="Observações clínicas da visita… (Ctrl+Enter para guardar)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    submitNote();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-secondary min-h-[48px] self-start lg:min-h-[38px] lg:self-stretch"
                disabled={!note.trim()}
                onClick={submitNote}
              >
                Guardar anotação
              </button>
            </section>
          </aside>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-paper-line-strong bg-paper px-5 py-3 sm:px-10 lg:hidden">
        {actionControls}
      </div>
    </>
  );
}
