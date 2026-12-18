"use client";

import { useState, useTransition } from "react";
import { createBroadcast, loadSuggestedCalendar, publishBroadcastNow, setBroadcastPaused } from "./actions";

export type BroadcastItem = {
  id: string;
  body: string;
  scheduled_for: string;
  status: "agendada" | "publicada" | "pausada";
  published_at: string | null;
  delivered: number;
  emailed: number;
};

const WHEN = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Belem",
});

const STATUS_LABEL = { agendada: "Agendada", publicada: "Publicada", pausada: "Pausada" } as const;
const STATUS_STYLE = {
  agendada: "bg-status-pending-soft text-status-pending-text",
  publicada: "bg-status-positive-soft text-status-positive-text",
  pausada: "bg-status-neutral-soft text-status-neutral-text",
} as const;

export function MuralManager({ items, defaultWhen }: { items: BroadcastItem[]; defaultWhen: string }) {
  const [isPending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Pausar é reversível: a tela já muda e volta atrás se o servidor recusar.
  const [pausedOverride, setPausedOverride] = useState<Record<string, boolean>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  function run(task: () => Promise<{ success: true; message?: string } | { success: false; error: string }>, onOk?: () => void) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const r = await task();
      if (!r.success) {
        setError(r.error);
        return;
      }
      if (r.message) setNotice(r.message);
      onOk?.();
    });
  }

  function togglePause(item: BroadcastItem, currentlyPaused: boolean) {
    const next = !currentlyPaused;
    setPausedOverride((o) => ({ ...o, [item.id]: next }));
    setError(null);
    startTransition(async () => {
      const r = await setBroadcastPaused(item.id, next);
      if (!r.success) {
        setPausedOverride((o) => ({ ...o, [item.id]: currentlyPaused }));
        setError(r.error);
      }
    });
  }

  const empty = items.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {empty ? (
          <>
            <button type="button" className="btn btn-primary" disabled={isPending} onClick={() => run(loadSuggestedCalendar)}>
              {isPending ? "Carregando..." : "Carregar calendário sugerido"}
            </button>
            <button type="button" className="btn btn-secondary" disabled={isPending} onClick={() => setShowForm((v) => !v)}>
              Nova publicação
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" disabled={isPending} onClick={() => setShowForm((v) => !v)}>
            Nova publicação
          </button>
        )}
      </div>

      {empty && !showForm && (
        <p className="text-sm text-ink-muted">
          Nenhuma publicação ainda. O calendário sugerido agenda 12 recados, um por semana, sempre às terças às 10h.
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-status-negative-soft px-3 py-2 text-sm text-status-negative-text">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-status-positive-soft px-3 py-2 text-sm text-status-positive-text">
          {notice}
        </p>
      )}

      {showForm && (
        <form
          className="card flex flex-col gap-3"
          action={(formData) => run(() => createBroadcast(formData), () => setShowForm(false))}
        >
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Texto para as famílias
            <textarea name="body" required maxLength={1000} rows={4} className="input" placeholder="Escreva o recado do mural" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Quando publicar
            <input type="datetime-local" name="scheduled_for" required defaultValue={defaultWhen} className="input" />
          </label>
          <div>
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Salvando..." : "Agendar publicação"}
            </button>
          </div>
        </form>
      )}

      <ul className="flex flex-col gap-3">
        {items.map((item) => {
          const isPaused = pausedOverride[item.id] ?? item.status === "pausada";
          const status = item.status === "publicada" ? "publicada" : isPaused ? "pausada" : "agendada";
          const paused = status === "pausada";
          const expanded = openId === item.id;
          return (
            <li key={item.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-ink capitalize">{WHEN.format(new Date(item.scheduled_for))}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
                {item.status === "publicada" && (
                  <span className="text-sm text-ink-muted">
                    Entregue a {item.delivered} {item.delivered === 1 ? "família" : "famílias"} · {item.emailed}{" "}
                    {item.emailed === 1 ? "e-mail enviado" : "e-mails enviados"}
                  </span>
                )}
              </div>
              <p className={`text-sm text-ink ${expanded ? "whitespace-pre-line" : "line-clamp-2"}`}>{item.body}</p>
              {item.status !== "publicada" && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-sm btn-secondary" disabled={isPending} onClick={() => togglePause(item, paused)}>
                    {paused ? "Retomar" : "Pausar"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={isPending}
                    onClick={() => run(() => publishBroadcastNow(item.id))}
                  >
                    {isPending ? "Publicando..." : "Publicar agora"}
                  </button>
                </div>
              )}
              {item.body.length > 140 && (
                <div>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-expanded={expanded}
                    onClick={() => setOpenId(expanded ? null : item.id)}
                  >
                    {expanded ? "Ocultar texto" : "Ver texto completo"}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
