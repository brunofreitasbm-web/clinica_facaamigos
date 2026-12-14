"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, Paperclip, X } from "lucide-react";

import {
  getFamilyThread,
  listFamilyThreadsWithMeta,
  resolveFamilyThread,
  searchFamilyPatients,
  sendFamilyMessageForm,
  type FamilyChatMessage,
  type FamilyPatientHit,
} from "@/app/supervisao/familia-actions";
import type { FamilyThread } from "@/lib/family-threads-pure";
import { MAX_CHAT_ATTACHMENT_BYTES, portalChatSubjectLabel } from "@/lib/portal-chat-subjects";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

/** Painel lateral do Chat Famílias (Supervisão): lista de conversas, filtro por responsável e envio com anexo. */
export function FamiliaPainel({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [threads, setThreads] = useState<FamilyThread[] | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [scope, setScope] = useState<"all" | "mine">("all");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<FamilyPatientHit[]>([]);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  const reload = useCallback(async () => {
    const res = await listFamilyThreadsWithMeta();
    setCurrentUserId(res.currentUserId);
    setThreads(res.threads);
    onChanged();
  }, [onChanged]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const t = setTimeout(async () => setHits(await searchFamilyPatients(query)), 250);
    return () => clearTimeout(t);
  }, [query]);

  const q = query.trim().toLowerCase();
  const mineCount = (threads ?? []).filter((t) => currentUserId && t.assignedSupervisorId === currentUserId).length;
  const shown = (threads ?? []).filter((t) => {
    if (scope === "mine" && (!currentUserId || t.assignedSupervisorId !== currentUserId)) return false;
    return !q || t.patientName.toLowerCase().includes(q);
  });
  const extra = hits.filter((h) => !(threads ?? []).some((t) => t.patientId === h.id));

  return (
    <aside
      role="dialog"
      aria-label="Chat Famílias"
      className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l bg-paper shadow-2xl print:hidden"
      style={{ borderColor: "var(--color-divider)" }}
    >
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: "var(--color-divider)" }}>
        {open ? (
          <button type="button" className="btn btn-secondary flex items-center gap-1 text-xs" onClick={() => { setOpen(null); void reload(); }}>
            <ArrowLeft size={14} aria-hidden /> Voltar
          </button>
        ) : (
          <h2 className="m-0 text-base font-bold">Chat Famílias</h2>
        )}
        <button type="button" aria-label="Fechar" className="btn btn-secondary p-2" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>

      {open ? (
        <Conversa key={open.id} patient={open} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="flex gap-2" role="group" aria-label="Filtrar conversas">
            <button
              type="button"
              aria-pressed={scope === "all"}
              className={`btn btn-sm flex-1 ${scope === "all" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setScope("all")}
            >
              Todas ({threads?.length ?? 0})
            </button>
            <button
              type="button"
              aria-pressed={scope === "mine"}
              className={`btn btn-sm flex-1 ${scope === "mine" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setScope("mine")}
            >
              Meus pacientes ({mineCount})
            </button>
          </div>
          <input
            className="input"
            placeholder="Buscar criança pelo nome…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar criança"
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {threads === null ? (
              <div className="flex flex-col gap-2" aria-busy>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-md" style={{ background: "var(--color-surface)" }} />
                ))}
              </div>
            ) : (
              <>
                {shown.length === 0 && extra.length === 0 && (
                  <p className="text-sm text-ink-faint">
                    {scope === "mine"
                      ? "Nenhuma conversa atribuída a você no momento."
                      : "Nenhuma mensagem da família. Busque uma criança para enviar um recado."}
                  </p>
                )}
                {shown.map((t) => {
                  const subjectLabel = portalChatSubjectLabel(t.lastSubject);
                  return (
                    <button /* ui-exempt: item de lista */
                      key={t.patientId}
                      type="button"
                      onClick={() => setOpen({ id: t.patientId, name: t.patientName })}
                      className="flex w-full items-start justify-between gap-3 border-b py-3 text-left text-sm"
                      style={{ borderColor: "var(--color-divider)" }}
                    >
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">{t.patientName}</span>
                          {subjectLabel && (
                            <span className="rounded-full border border-divider px-2 py-0.5 text-[10px] font-medium text-ink-soft">
                              {subjectLabel}
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-ink-soft">{t.lastBody}</span>
                        <span className="block text-xs text-ink-faint">{fmt(t.lastAt)}</span>
                      </span>
                      {t.unread > 0 && <span className="tag-status st-agendada">{t.unread} nova(s)</span>}
                    </button>
                  );
                })}
                {extra.map((h) => (
                  <button /* ui-exempt: item de lista */
                    key={h.id}
                    type="button"
                    onClick={() => setOpen({ id: h.id, name: h.name })}
                    className="flex w-full items-center justify-between border-b py-3 text-left text-sm"
                    style={{ borderColor: "var(--color-divider)" }}
                  >
                    <span className="font-semibold">{h.name}</span>
                    <span className="text-xs text-ink-faint">Novo recado</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

function Conversa({ patient }: { patient: { id: string; name: string } }) {
  const [messages, setMessages] = useState<FamilyChatMessage[] | null>(null);
  const [reply, setReply] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getFamilyThread(patient.id).then(setMessages);
  }, [patient.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function send() {
    const text = reply.trim();
    if ((!text && !file) || pending) return;
    setError(null);
    const attachedFile = file;
    const temp: FamilyChatMessage = {
      id: `tmp-${Date.now()}`,
      direction: "outbound",
      body: text,
      sentAt: new Date().toISOString(),
      subject: null,
      hasAttachment: Boolean(attachedFile),
      attachmentMime: attachedFile?.type ?? null,
    };
    setMessages((m) => [...(m ?? []), temp]);
    setReply("");
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";

    const fd = new FormData();
    fd.set("body", text);
    if (attachedFile) fd.set("attachment", attachedFile);

    start(async () => {
      const r = await sendFamilyMessageForm(patient.id, fd);
      if (!r.success) {
        setMessages((m) => (m ?? []).filter((x) => x.id !== temp.id));
        setReply(text);
        setFile(attachedFile);
        setError(r.error);
      } else {
        setMessages(await getFamilyThread(patient.id));
      }
    });
  }

  function resolve() {
    setError(null);
    start(async () => {
      const r = await resolveFamilyThread(patient.id);
      if (!r.success) setError(r.error);
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <h3 className="m-0 text-sm font-bold">{patient.name}</h3>
        <button type="button" className="btn btn-link" onClick={resolve} disabled={pending}>
          Marcar como resolvido
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {messages === null ? (
          <div className="h-16 animate-pulse rounded-md" style={{ background: "var(--color-surface)" }} aria-busy />
        ) : messages.length === 0 ? (
          <p className="text-sm text-ink-faint">Ainda sem mensagens. Escreva a primeira abaixo.</p>
        ) : (
          <div className="flex flex-col gap-2 pb-2">
            {messages.map((m) => {
              const subjectLabel = portalChatSubjectLabel(m.subject);
              return (
                <div
                  key={m.id}
                  className={`max-w-[85%] rounded-md px-3 py-2 text-sm ${m.direction === "outbound" ? "self-end" : "self-start"}`}
                  style={{ background: m.direction === "outbound" ? "var(--color-accent-soft, var(--color-surface))" : "var(--color-surface)" }}
                >
                  {subjectLabel && (
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                      {subjectLabel}
                    </div>
                  )}
                  {m.body && <div className="whitespace-pre-wrap">{m.body}</div>}
                  {m.hasAttachment && !m.id.startsWith("tmp-") && (
                    <a
                      href={`/api/arquivos/mensagem/${m.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary mt-1.5 inline-flex items-center gap-1 text-xs"
                    >
                      <Paperclip size={12} aria-hidden /> Abrir anexo
                    </a>
                  )}
                  <div className="mt-1 text-[11px] text-ink-faint">{fmt(m.sentAt)}</div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t p-4" style={{ borderColor: "var(--color-divider)" }}>
        {error && <p className="m-0 text-xs" style={{ color: "var(--status-falta)" }}>{error}</p>}
        {file && (
          <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs" style={{ borderColor: "var(--color-divider)" }}>
            <span className="truncate">{file.name}</span>
            <button
              type="button"
              aria-label="Remover anexo"
              className="btn btn-secondary p-1"
              onClick={() => {
                setFile(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            >
              <X size={12} aria-hidden />
            </button>
          </div>
        )}
        <textarea
          className="input"
          rows={3}
          placeholder="Escreva para a família…"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <label className="btn btn-secondary inline-flex cursor-pointer items-center gap-1 text-xs">
            <Paperclip size={14} aria-hidden />
            Anexar
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const selected = e.target.files?.[0] ?? null;
                if (selected && selected.size > MAX_CHAT_ATTACHMENT_BYTES) {
                  setError("O anexo deve ter no máximo 10 MB.");
                  e.target.value = "";
                  return;
                }
                setError(null);
                setFile(selected);
              }}
            />
          </label>
          <button type="button" className="btn btn-primary" disabled={pending || (!reply.trim() && !file)} onClick={send}>
            {pending ? "Enviando…" : "Enviar"}
          </button>
        </div>
      </div>
    </div>
  );
}
