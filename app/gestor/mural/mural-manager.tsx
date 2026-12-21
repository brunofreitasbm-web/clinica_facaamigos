"use client";

import { useState, useTransition } from "react";
import { activateTrack, createBroadcast, loadSuggestedCalendar, loadSuggestedTrack, publishBroadcastNow, setBroadcastPaused } from "./actions";

export type BroadcastItem = {
  id: string;
  body: string;
  scheduled_for: string;
  status: "agendada" | "publicada" | "pausada";
  published_at: string | null;
  poll_options: string[] | null;
  /** Número na trilha de boas-vindas; nulo = calendário geral (por data). */
  track_position: number | null;
  /** Dias depois do post anterior da trilha. */
  track_gap_days: number | null;
  delivered: number;
  emailed: number;
  /** Placar da enquete já publicada; nulo para recado comum ou enquete ainda não publicada. */
  poll: {
    rows: { label: string; votes: number; pct: number }[];
    total: number;
    participationPct: number;
    comparison: string;
  } | null;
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

export function MuralManager({ items, track, defaultWhen }: { items: BroadcastItem[]; track: BroadcastItem[]; defaultWhen: string }) {
  const [isPending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [isPoll, setIsPoll] = useState(false);
  const [mode, setMode] = useState<"trilha" | "data">("trilha");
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
  const trackPaused = track.filter((t) => (pausedOverride[t.id] ?? t.status === "pausada")).length;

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
          action={(formData) => run(() => createBroadcast(formData), () => {
            setShowForm(false);
            setIsPoll(false);
          })}
        >
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Texto para as famílias
            <textarea name="body" required maxLength={1000} rows={4} className="input" placeholder="Escreva o recado do mural" />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" name="poll" checked={isPoll} onChange={(e) => setIsPoll(e.target.checked)} />
            É uma enquete (a família responde com um toque)
          </label>
          {isPoll && (
            <div className="flex flex-col gap-2">
              {[1, 2, 3, 4].map((n) => (
                <input
                  key={n}
                  name="option"
                  className="input"
                  maxLength={60}
                  required={n <= 2}
                  placeholder={n <= 2 ? `Opção ${n}` : `Opção ${n} (opcional)`}
                  aria-label={`Opção ${n}`}
                />
              ))}
            </div>
          )}
          <fieldset className="flex flex-col gap-2 text-sm text-ink">
            <legend className="font-semibold">Quando publicar</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" value="trilha" checked={mode === "trilha"} onChange={() => setMode("trilha")} />
              Na trilha de boas-vindas (cada família recebe na ordem, a partir do primeiro acesso)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" value="data" checked={mode === "data"} onChange={() => setMode("data")} />
              Numa data, para todas as famílias
            </label>
          </fieldset>
          {mode === "trilha" ? (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Dias depois do post anterior da trilha
              <input type="number" name="gap_days" min={0} max={60} required defaultValue={3} className="input" />
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Dia e hora
              <input type="datetime-local" name="scheduled_for" required defaultValue={defaultWhen} className="input" />
            </label>
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Salvando..." : mode === "trilha" ? "Pôr no fim da trilha" : "Agendar publicação"}
            </button>
          </div>
        </form>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="trilha-titulo">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="trilha-titulo" className="text-base font-bold text-ink">
            Trilha de boas-vindas
          </h2>
          {track.length === 0 ? (
            <button type="button" className="btn btn-secondary" disabled={isPending} onClick={() => run(loadSuggestedTrack)}>
              {isPending ? "Carregando..." : "Carregar trilha sugerida"}
            </button>
          ) : (
            trackPaused > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isPending}
                onClick={() => run(activateTrack, () => setPausedOverride({}))}
              >
                {isPending ? "Ativando..." : `Ativar a trilha (${trackPaused} pausados)`}
              </button>
            )
          )}
        </div>
        <p className="text-sm text-ink-muted">
          {track.length === 0
            ? "Posts numerados que cada família recebe na ordem, a partir do primeiro acesso ao portal. Quem entra depois também vê tudo."
            : "Cada família recebe o próximo número no intervalo marcado, a partir do primeiro acesso. Pausado = pulado."}
        </p>
        {track.length > 0 && (
          <ol className="flex flex-col gap-2">
            {track.map((item) => {
              const paused = pausedOverride[item.id] ?? item.status === "pausada";
              const expanded = openId === item.id;
              return (
                <li key={item.id} className="card flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink tabular-figure">{String(item.track_position).padStart(2, "0")}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[paused ? "pausada" : "agendada"]}`}>
                      {paused ? "Pausado" : "Ativo"}
                    </span>
                    {item.poll_options && (
                      <span className="rounded-full bg-status-active-soft px-2.5 py-0.5 text-xs font-semibold text-status-active-text">Enquete</span>
                    )}
                    <span className="text-sm text-ink-muted">
                      {item.track_gap_days ? `${item.track_gap_days} dias depois do anterior` : "Logo no primeiro acesso"} · Entregue a{" "}
                      {item.delivered} {item.delivered === 1 ? "família" : "famílias"}
                    </span>
                  </div>
                  <p className={`text-sm text-ink ${expanded ? "whitespace-pre-line" : "line-clamp-2"}`}>{item.body}</p>
                  {item.poll && (
                    <p className="text-sm text-ink-muted">
                      {item.poll.total} de {item.delivered} famílias responderam ({item.poll.participationPct}%). Placar em Visão geral &gt; Enquetes das famílias.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-sm btn-secondary" disabled={isPending} onClick={() => togglePause(item, paused)}>
                      {paused ? "Ativar" : "Pausar"}
                    </button>
                    {item.body.length > 140 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-expanded={expanded}
                        onClick={() => setOpenId(expanded ? null : item.id)}
                      >
                        {expanded ? "Ocultar texto" : "Ver texto completo"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <h2 className="text-base font-bold text-ink">Calendário geral (por data)</h2>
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
                {item.poll_options && (
                  <span className="rounded-full bg-status-active-soft px-2.5 py-0.5 text-xs font-semibold text-status-active-text">Enquete</span>
                )}
                {item.status === "publicada" && (
                  <span className="text-sm text-ink-muted">
                    Entregue a {item.delivered} {item.delivered === 1 ? "família" : "famílias"} · {item.emailed}{" "}
                    {item.emailed === 1 ? "e-mail enviado" : "e-mails enviados"}
                  </span>
                )}
              </div>
              <p className={`text-sm text-ink ${expanded ? "whitespace-pre-line" : "line-clamp-2"}`}>{item.body}</p>
              {item.poll && (
                <div className="flex flex-col gap-2" aria-label="Placar da enquete">
                  {item.poll.rows.map((row) => (
                    <div key={row.label} className="flex flex-col gap-1">
                      <div className="flex justify-between text-sm text-ink">
                        <span>{row.label}</span>
                        <span className="tabular-figure">
                          {row.votes} {row.votes === 1 ? "voto" : "votos"} · {row.pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-status-neutral-soft">
                        <div className="h-2 rounded-full" style={{ width: `${row.pct}%`, background: "var(--color-accent)" }} />
                      </div>
                    </div>
                  ))}
                  <p className="text-sm text-ink-muted">
                    {item.poll.total} de {item.delivered} famílias responderam ({item.poll.participationPct}%) · {item.poll.comparison}
                  </p>
                </div>
              )}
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
