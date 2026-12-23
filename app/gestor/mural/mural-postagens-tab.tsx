"use client";

import { useState, useTransition } from "react";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";
import type { MuralKpis } from "@/lib/mural-supervisao-pure";
import type { MuralBroadcastItem } from "@/lib/mural-supervisao-data";
import {
  activateTrack,
  createBroadcast,
  loadSuggestedCalendar,
  loadSuggestedTrack,
  publishBroadcastNow,
  setBroadcastPaused,
} from "./actions";

type PostFilter = "todas" | "nao_publicadas" | "publicadas";

const WHEN = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Belem",
});

const STATUS_STYLE = {
  agendada: "bg-status-pending-soft text-status-pending-text",
  publicada: "bg-status-positive-soft text-status-positive-text",
  pausada: "bg-status-neutral-soft text-status-neutral-text",
} as const;

type Props = {
  calendarItems: MuralBroadcastItem[];
  trackItems: MuralBroadcastItem[];
  defaultWhen: string;
  kpis: MuralKpis;
  showForm: boolean;
  setShowForm: (v: boolean) => void;
  isPoll: boolean;
  setIsPoll: (v: boolean) => void;
  onOpenEnquetes: () => void;
};

export function MuralPostagensTab({
  calendarItems,
  trackItems,
  defaultWhen,
  kpis,
  showForm,
  setShowForm,
  isPoll,
  setIsPoll,
  onOpenEnquetes,
}: Props) {
  const [isPending, startTransition] = useTransition();
  const [filter, setFilter] = useState<PostFilter>("todas");
  const [mode, setMode] = useState<"trilha" | "data">("trilha");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pausedOverride, setPausedOverride] = useState<Record<string, boolean>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  function run(
    task: () => Promise<{ success: true; message?: string } | { success: false; error: string }>,
    onOk?: () => void,
  ) {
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

  function togglePause(item: MuralBroadcastItem, currentlyPaused: boolean) {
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

  const allItems = [...trackItems, ...calendarItems];
  const totalCount = allItems.length;
  const publishedCount = allItems.filter((i) => i.published).length;
  const unpublishedCount = totalCount - publishedCount;
  const matchesFilter = (item: MuralBroadcastItem) =>
    filter === "todas" ? true : filter === "publicadas" ? item.published : !item.published;

  const visibleTrack = trackItems.filter(matchesFilter);
  const visibleCalendar = calendarItems.filter(matchesFilter);
  const emptyCalendar = calendarItems.length === 0;
  const trackPaused = trackItems.filter((t) => pausedOverride[t.id] ?? t.status === "pausada").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <KpiCard
          variant="plain"
          size="md"
          label="Publicadas no mês"
          value={kpis.postsPublishedMonth}
          comparison={computeVariation(kpis.postsPublishedMonth, kpis.postsPublishedPrevMonth, {
            reference: "mês anterior",
          })}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Não publicadas"
          value={kpis.postsUnpublishedCount}
          caption={`de ${totalCount} ${totalCount === 1 ? "postagem" : "postagens"} na fila e trilha`}
          comparison={computeVariation(kpis.postsUnpublishedCount, publishedCount, {
            reference: "já publicadas",
            higherIsBetter: null,
          })}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filtrar postagens por publicação" className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "todas", label: `Todas (${totalCount})` },
              { key: "nao_publicadas", label: `Não publicadas (${unpublishedCount})` },
              { key: "publicadas", label: `Publicadas (${publishedCount})` },
            ] as const
          ).map((pill) => {
            const active = filter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(pill.key)}
                className={`btn btn-sm min-h-[44px] rounded-full ${active ? "btn-primary" : "btn-secondary"}`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {emptyCalendar ? (
            <>
              <button
                type="button"
                className="btn btn-primary min-h-[44px]"
                disabled={isPending}
                onClick={() => run(loadSuggestedCalendar)}
              >
                {isPending ? "Carregando..." : "Carregar calendário sugerido"}
              </button>
              <button
                type="button"
                className="btn btn-secondary min-h-[44px]"
                disabled={isPending}
                onClick={() => setShowForm(!showForm)}
              >
                Nova publicação
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary min-h-[44px]"
              disabled={isPending}
              onClick={() => setShowForm(!showForm)}
            >
              {showForm ? "Fechar formulário" : "Nova publicação"}
            </button>
          )}
        </div>
      </div>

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
        <NewBroadcastForm
          isPoll={isPoll}
          setIsPoll={setIsPoll}
          mode={mode}
          setMode={setMode}
          defaultWhen={defaultWhen}
          isPending={isPending}
          onCancel={() => {
            setShowForm(false);
            setIsPoll(false);
          }}
          onSubmit={(formData) =>
            run(
              () => createBroadcast(formData),
              () => {
                setShowForm(false);
                setIsPoll(false);
              },
            )
          }
        />
      )}

      <section className="flex flex-col gap-3" aria-labelledby="trilha-titulo">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="trilha-titulo" className="text-base font-bold text-ink">
            Trilha de boas-vindas
          </h2>
          {trackItems.length === 0 ? (
            <button
              type="button"
              className="btn btn-secondary min-h-[44px]"
              disabled={isPending}
              onClick={() => run(loadSuggestedTrack)}
            >
              {isPending ? "Carregando..." : "Carregar trilha sugerida"}
            </button>
          ) : (
            trackPaused > 0 && (
              <button
                type="button"
                className="btn btn-secondary min-h-[44px]"
                disabled={isPending}
                onClick={() => run(activateTrack, () => setPausedOverride({}))}
              >
                {isPending ? "Ativando..." : `Ativar a trilha (${trackPaused} pausados)`}
              </button>
            )
          )}
        </div>

        <p className="text-sm text-ink-muted">
          {trackItems.length === 0
            ? "Posts numerados que cada família recebe na ordem, a partir do primeiro acesso ao portal."
            : "Cada família recebe o próximo número no intervalo marcado, a partir do primeiro acesso. Pausado = pulado."}
        </p>

        {visibleTrack.length > 0 ? (
          <ol className="flex flex-col gap-2">
            {visibleTrack.map((item) => {
              const paused = pausedOverride[item.id] ?? item.status === "pausada";
              const expanded = openId === item.id;
              const badge = paused
                ? { label: "Pausada", style: STATUS_STYLE.pausada }
                : item.published
                  ? { label: "Publicada", style: STATUS_STYLE.publicada }
                  : { label: "Ativa na trilha · ainda não entregue", style: STATUS_STYLE.agendada };

              return (
                <li key={item.id} className="card flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink tabular-figure">
                      {String(item.track_position).padStart(2, "0")}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.style}`}>
                      {badge.label}
                    </span>
                    {item.poll_options && (
                      <span className="rounded-full bg-status-active-soft px-2.5 py-0.5 text-xs font-semibold text-status-active-text">
                        Enquete
                      </span>
                    )}
                    <span className="text-sm text-ink-muted">
                      {item.track_gap_days ? `${item.track_gap_days} dias depois do anterior` : "Logo no primeiro acesso"} · Entregue a{" "}
                      {item.delivered} {item.delivered === 1 ? "família" : "famílias"}
                    </span>
                  </div>
                  <p className={`text-sm text-ink ${expanded ? "whitespace-pre-line" : "line-clamp-2"}`}>{item.body}</p>
                  {item.poll && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                      <span>
                        {item.poll.total} de {item.delivered} famílias responderam ({item.poll.participationPct}%).
                      </span>
                      <button
                        type="button"
                        onClick={onOpenEnquetes}
                        className="btn btn-sm btn-ghost min-h-[44px]"
                      >
                        Ver placar em Enquetes
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary min-h-[44px]"
                      disabled={isPending}
                      onClick={() => togglePause(item, paused)}
                    >
                      {paused ? "Retomar" : "Pausar"}
                    </button>
                    {item.body.length > 140 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost min-h-[44px]"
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
        ) : (
          trackItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              <span>Nenhum post da trilha neste filtro.</span>
              <button type="button" className="btn btn-sm btn-ghost min-h-[44px]" onClick={() => setFilter("todas")}>
                Ver todas as postagens
              </button>
            </div>
          )
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="calendario-titulo">
        <h2 id="calendario-titulo" className="text-base font-bold text-ink">
          Calendário geral (por data)
        </h2>

        {emptyCalendar ? (
          <p className="text-sm text-ink-muted">
            Nenhuma publicação agendada no calendário ainda. O calendário sugerido agenda 12 recados semanais e 3 enquetes.
          </p>
        ) : visibleCalendar.length === 0 ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <span>Nenhuma publicação do calendário neste filtro.</span>
            <button type="button" className="btn btn-sm btn-ghost min-h-[44px]" onClick={() => setFilter("todas")}>
              Ver todas as postagens
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {visibleCalendar.map((item) => {
              const isPaused = pausedOverride[item.id] ?? item.status === "pausada";
              const status = item.published ? "publicada" : isPaused ? "pausada" : "agendada";
              const statusLabel = status === "publicada" ? "Publicada" : status === "pausada" ? "Pausada" : "Agendada";
              const paused = status === "pausada";
              const expanded = openId === item.id;

              return (
                <li key={item.id} className="card flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink capitalize">
                      {WHEN.format(new Date(item.scheduled_for))}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
                      {statusLabel}
                    </span>
                    {item.poll_options && (
                      <span className="rounded-full bg-status-active-soft px-2.5 py-0.5 text-xs font-semibold text-status-active-text">
                        Enquete
                      </span>
                    )}
                    {item.published && (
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
                            <div
                              className="h-2 rounded-full"
                              style={{ width: `${row.pct}%`, background: "var(--color-accent)" }}
                            />
                          </div>
                        </div>
                      ))}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-muted">
                        <span>
                          {item.poll.total} de {item.delivered} famílias responderam ({item.poll.participationPct}%) ·{" "}
                          {item.poll.comparison}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenEnquetes}
                          className="btn btn-sm btn-ghost min-h-[44px]"
                        >
                          Ver todas em Enquetes
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!item.published && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary min-h-[44px]"
                          disabled={isPending}
                          onClick={() => togglePause(item, paused)}
                        >
                          {paused ? "Retomar" : "Pausar"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost min-h-[44px]"
                          disabled={isPending}
                          onClick={() => run(() => publishBroadcastNow(item.id))}
                        >
                          {isPending ? "Publicando..." : "Publicar agora"}
                        </button>
                      </>
                    )}
                    {item.body.length > 140 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost min-h-[44px]"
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
          </ul>
        )}
      </section>
    </div>
  );
}

function NewBroadcastForm({
  isPoll,
  setIsPoll,
  mode,
  setMode,
  defaultWhen,
  isPending,
  onCancel,
  onSubmit,
}: {
  isPoll: boolean;
  setIsPoll: (v: boolean) => void;
  mode: "trilha" | "data";
  setMode: (v: "trilha" | "data") => void;
  defaultWhen: string;
  isPending: boolean;
  onCancel: () => void;
  onSubmit: (formData: FormData) => void;
}) {
  return (
    <form className="card flex flex-col gap-3" action={onSubmit}>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
        Texto para as famílias
        <textarea
          name="body"
          required
          maxLength={1000}
          rows={4}
          className="input"
          placeholder={isPoll ? "Escreva a pergunta da enquete para as famílias" : "Escreva o recado do mural"}
        />
      </label>
      <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-ink">
        <input type="checkbox" name="poll" checked={isPoll} onChange={(e) => setIsPoll(e.target.checked)} />
        É uma enquete (a família responde com um toque)
      </label>
      {isPoll && (
        <div className="flex flex-col gap-2">
          {[1, 2, 3, 4].map((n) => (
            <input
              key={n}
              name="option"
              className="input min-h-[44px]"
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
        <label className="flex min-h-[44px] items-center gap-2">
          <input type="radio" name="mode" value="trilha" checked={mode === "trilha"} onChange={() => setMode("trilha")} />
          Na trilha de boas-vindas (cada família recebe na ordem, a partir do primeiro acesso)
        </label>
        <label className="flex min-h-[44px] items-center gap-2">
          <input type="radio" name="mode" value="data" checked={mode === "data"} onChange={() => setMode("data")} />
          Numa data, para todas as famílias
        </label>
      </fieldset>
      {mode === "trilha" ? (
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Dias depois do post anterior da trilha
          <input type="number" name="gap_days" min={0} max={60} required defaultValue={3} className="input min-h-[44px]" />
        </label>
      ) : (
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Dia e hora
          <input
            type="datetime-local"
            name="scheduled_for"
            required
            defaultValue={defaultWhen}
            className="input min-h-[44px]"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={isPending}>
          {isPending ? "Salvando..." : mode === "trilha" ? "Pôr no fim da trilha" : "Agendar publicação"}
        </button>
        <button type="button" className="btn btn-secondary min-h-[44px]" disabled={isPending} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
