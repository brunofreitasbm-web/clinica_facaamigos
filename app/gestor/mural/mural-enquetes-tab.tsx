"use client";

import { useState, useTransition } from "react";
import { KpiCard, KpiComparisonLine } from "@/components/kpi-card";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { computeVariation } from "@/lib/kpi-variation";
import type { PollPanel } from "@/lib/enquetes-painel-pure";
import type { MuralBroadcastItem } from "@/lib/mural-supervisao-data";
import { publishBroadcastNow, setBroadcastPaused } from "./actions";

const PP = { reference: "enquete anterior", mode: "abs", unit: " p.p." } as const;
const MES = { reference: "mês anterior" } as const;

const WHEN = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: CLINIC_TIMEZONE,
});

type Props = {
  pollPanel: PollPanel;
  unpublishedPolls: MuralBroadcastItem[];
  onCreatePoll: () => void;
};

export function MuralEnquetesTab({ pollPanel, unpublishedPolls, onCreatePoll }: Props) {
  const [isPending, startTransition] = useTransition();
  const [pausedOverride, setPausedOverride] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function togglePause(item: MuralBroadcastItem, currentlyPaused: boolean) {
    const next = !currentlyPaused;
    setPausedOverride((o) => ({ ...o, [item.id]: next }));
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const r = await setBroadcastPaused(item.id, next);
      if (!r.success) {
        setPausedOverride((o) => ({ ...o, [item.id]: currentlyPaused }));
        setError(r.error);
      }
    });
  }

  function publishNow(id: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const r = await publishBroadcastNow(id);
      if (!r.success) {
        setError(r.error);
        return;
      }
      if (r.message) setNotice(r.message);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-ink-muted">
          Placar agregado e anônimo das enquetes respondidas pelas famílias no portal.
        </p>
        <button type="button" className="btn btn-primary min-h-[44px]" onClick={onCreatePoll}>
          Criar enquete
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          variant="plain"
          size="md"
          label="Participação na última enquete"
          value={pollPanel.latest ? `${pollPanel.latest.participationPct}%` : "–"}
          caption="das famílias que receberam"
          comparison={computeVariation(
            pollPanel.latest?.participationPct,
            pollPanel.latest?.previousParticipationPct,
            PP,
          )}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Votos no mês"
          value={pollPanel.month.votes}
          comparison={computeVariation(pollPanel.month.votes, pollPanel.previousMonth.votes, MES)}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Enquetes publicadas no mês"
          value={pollPanel.month.polls}
          comparison={computeVariation(pollPanel.month.polls, pollPanel.previousMonth.polls, MES)}
        />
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

      <section className="flex flex-col gap-3" aria-labelledby="enquetes-publicadas-titulo">
        <h2 id="enquetes-publicadas-titulo" className="text-base font-bold text-ink">
          Enquetes publicadas
        </h2>
        {pollPanel.items.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink">
            <span>Nenhuma enquete publicada ainda.</span>
            <button type="button" className="btn btn-sm btn-secondary min-h-[44px]" onClick={onCreatePoll}>
              Criar primeira enquete
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Resultado por enquete">
            {pollPanel.items.map((item) => (
              <li key={item.id} className="rounded-lg border border-neutral-200 bg-white">
                <details>
                  <summary className="flex min-h-[44px] cursor-pointer flex-col gap-1 p-4">
                    <span className="text-xs text-ink-muted">
                      {new Date(item.publishedAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                    </span>
                    <span className="line-clamp-2 text-sm font-semibold text-ink">{item.body}</span>
                    <span className="text-sm text-ink">
                      {item.leader
                        ? `Mais votada: ${item.leader.label} (${item.leader.pct}%)`
                        : item.total > 0
                          ? "Empate entre as mais votadas"
                          : "Sem votos ainda"}
                      {" · "}
                      <span className="tabular-figure">
                        {item.total} de {item.delivered} famílias ({item.participationPct}%)
                      </span>
                    </span>
                    <KpiComparisonLine
                      comparison={computeVariation(item.participationPct, item.previousParticipationPct, PP)}
                    />
                  </summary>
                  <div className="flex flex-col gap-2 border-t border-neutral-200 p-4" aria-label="Placar da enquete">
                    {item.rows.map((row) => (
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
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {unpublishedPolls.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="enquetes-fila-titulo">
          <h2 id="enquetes-fila-titulo" className="text-base font-bold text-ink">
            Enquetes ainda não publicadas ({unpublishedPolls.length})
          </h2>
          <ul className="flex flex-col gap-2">
            {unpublishedPolls.map((item) => {
              const paused = pausedOverride[item.id] ?? item.status === "pausada";
              const isTrack = item.track_position !== null;
              const badge = paused
                ? { label: "Pausada", cls: "bg-status-neutral-soft text-status-neutral-text" }
                : isTrack
                  ? { label: "Ativa na trilha · ainda não entregue", cls: "bg-status-pending-soft text-status-pending-text" }
                  : { label: "Agendada", cls: "bg-status-pending-soft text-status-pending-text" };

              return (
                <li key={item.id} className="card flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink capitalize">
                      {isTrack
                        ? `Trilha #${String(item.track_position).padStart(2, "0")}`
                        : WHEN.format(new Date(item.scheduled_for))}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="m-0 line-clamp-2 text-sm text-ink">{item.body}</p>
                  {item.poll_options && item.poll_options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.poll_options.map((opt) => (
                        <span
                          key={opt}
                          className="rounded-full border border-divider px-2.5 py-0.5 text-xs text-ink-soft"
                        >
                          {opt}
                        </span>
                      ))}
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
                    {!isTrack && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost min-h-[44px]"
                        disabled={isPending}
                        onClick={() => publishNow(item.id)}
                      >
                        {isPending ? "Publicando..." : "Publicar agora"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
