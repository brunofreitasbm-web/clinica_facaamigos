"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, X } from "lucide-react";

import {
  getFamilyThread,
  listFamilyThreads,
  resolveFamilyThread,
  searchFamilyPatients,
  sendFamilyMessage,
  type FamilyChatMessage,
  type FamilyPatientHit,
} from "@/app/supervisao/familia-actions";
import { FeedPostForm } from "@/app/recepcao/pacientes/[id]/feed-post-form";
import type { FamilyThread } from "@/lib/family-threads-pure";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

/** Painel lateral do Módulo Responsável: lista de famílias → conversa + recado no Mural. */
export function FamiliaPainel({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [threads, setThreads] = useState<FamilyThread[] | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<FamilyPatientHit[]>([]);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  const reload = useCallback(async () => {
    setThreads(await listFamilyThreads());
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

  // Busca de criança sem conversa ainda (debounce curto).
  useEffect(() => {
    const t = setTimeout(async () => setHits(await searchFamilyPatients(query)), 250);
    return () => clearTimeout(t);
  }, [query]);

  const q = query.trim().toLowerCase();
  const shown = (threads ?? []).filter((t) => !q || t.patientName.toLowerCase().includes(q));
  const extra = hits.filter((h) => !(threads ?? []).some((t) => t.patientId === h.id));

  return (
    <aside
      role="dialog"
      aria-label="Famílias: mensagens e Mural"
      className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l bg-paper shadow-2xl print:hidden"
      style={{ borderColor: "var(--color-divider)" }}
    >
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: "var(--color-divider)" }}>
        {open ? (
          <button type="button" className="btn btn-secondary flex items-center gap-1 text-xs" onClick={() => { setOpen(null); void reload(); }}>
            <ArrowLeft size={14} aria-hidden /> Voltar
          </button>
        ) : (
          <h2 className="m-0 text-base font-bold">Famílias</h2>
        )}
        <button type="button" aria-label="Fechar" className="btn btn-secondary p-2" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>

      {open ? (
        <Conversa key={open.id} patient={open} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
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
                  <p className="text-sm text-ink-faint">Nenhuma mensagem da família. Busque uma criança para enviar um recado.</p>
                )}
                {shown.map((t) => (
                  <button /* ui-exempt: item de lista */
                    key={t.patientId}
                    type="button"
                    onClick={() => setOpen({ id: t.patientId, name: t.patientName })}
                    className="flex w-full items-start justify-between gap-3 border-b py-3 text-left text-sm"
                    style={{ borderColor: "var(--color-divider)" }}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">{t.patientName}</span>
                      <span className="block truncate text-xs text-ink-soft">{t.lastBody}</span>
                      <span className="block text-xs text-ink-faint">{fmt(t.lastAt)}</span>
                    </span>
                    {t.unread > 0 && <span className="tag-status st-agendada">{t.unread} nova(s)</span>}
                  </button>
                ))}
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
  const [error, setError] = useState<string | null>(null);
  const [mural, setMural] = useState(false);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void getFamilyThread(patient.id).then(setMessages);
  }, [patient.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function send() {
    const text = reply.trim();
    if (!text || pending) return;
    setError(null);
    // Otimista: a mensagem aparece já; em erro volta o texto e avisa.
    const temp: FamilyChatMessage = { id: `tmp-${Date.now()}`, direction: "outbound", body: text, sentAt: new Date().toISOString() };
    setMessages((m) => [...(m ?? []), temp]);
    setReply("");
    start(async () => {
      const r = await sendFamilyMessage(patient.id, text);
      if (!r.success) {
        setMessages((m) => (m ?? []).filter((x) => x.id !== temp.id));
        setReply(text);
        setError(r.error);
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
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-md px-3 py-2 text-sm ${m.direction === "outbound" ? "self-end" : "self-start"}`}
                style={{ background: m.direction === "outbound" ? "var(--color-accent-soft, var(--color-surface))" : "var(--color-surface)" }}
              >
                <div>{m.body}</div>
                <div className="mt-1 text-[11px] text-ink-faint">{fmt(m.sentAt)}</div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t p-4" style={{ borderColor: "var(--color-divider)" }}>
        {error && <p className="m-0 text-xs" style={{ color: "var(--status-falta)" }}>{error}</p>}
        {mural ? (
          <>
            <FeedPostForm patientId={patient.id} />
            <button type="button" className="btn btn-link self-start" onClick={() => setMural(false)}>
              Voltar para mensagem
            </button>
          </>
        ) : (
          <>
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
              <button type="button" className="btn btn-link" onClick={() => setMural(true)}>
                Publicar no Mural
              </button>
              <button type="button" className="btn btn-primary" disabled={pending || !reply.trim()} onClick={send}>
                {pending ? "Enviando…" : "Enviar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
