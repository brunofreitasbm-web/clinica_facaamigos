// lib/enquetes-painel-pure.ts
// Painel de enquetes do mural da família (Gestão > Visão geral > Enquetes):
// números agregados das enquetes publicadas, como retorno das famílias para
// melhorar a clínica. Nunca trata votos individuais, só o placar por opção.
// Puro (sem React nem Supabase), para rodar em `node --test`.

import { pollSummary, type PollSummary } from "./mural-poll-pure.ts";

const BELEM_OFFSET_MS = 3 * 60 * 60 * 1000; // UTC-3, sem horário de verão

export type PublishedPoll = {
  id: string;
  body: string;
  published_at: string;
  poll_options: string[];
  delivered: number;
};

export type PollVote = { broadcast_id: string; option_index: number; votes: number };

export type PollPanelItem = PollSummary & {
  id: string;
  body: string;
  publishedAt: string;
  delivered: number;
  /** Opção mais votada; null sem votos ou com empate no topo. */
  leader: { label: string; pct: number } | null;
  /** Participação da enquete publicada antes desta; null na primeira. */
  previousParticipationPct: number | null;
};

export type PollPanel = {
  items: PollPanelItem[]; // mais recente primeiro
  latest: { participationPct: number; previousParticipationPct: number | null } | null;
  month: { polls: number; votes: number };
  previousMonth: { polls: number; votes: number };
};

/** "2027-01" do mês de Belém em que o instante cai. */
export function belemMonthKey(iso: string | Date): string {
  const d = new Date(new Date(iso).getTime() - BELEM_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function previousMonthKey(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function buildPollPanel(polls: readonly PublishedPoll[], votes: readonly PollVote[], now: Date): PollPanel {
  const votesById = new Map<string, { option_index: number; votes: number }[]>();
  for (const v of votes) {
    const list = votesById.get(v.broadcast_id) ?? [];
    list.push({ option_index: v.option_index, votes: v.votes });
    votesById.set(v.broadcast_id, list);
  }

  const ordered = [...polls].sort((a, b) => a.published_at.localeCompare(b.published_at));
  const thisMonth = belemMonthKey(now);
  const lastMonth = previousMonthKey(thisMonth);
  const month = { polls: 0, votes: 0 };
  const previousMonth = { polls: 0, votes: 0 };

  let previous: number | null = null;
  const chronological: PollPanelItem[] = ordered.map((p) => {
    const summary = pollSummary(p.poll_options, votesById.get(p.id) ?? [], p.delivered);
    const top = Math.max(0, ...summary.rows.map((r) => r.votes));
    const leaders = summary.rows.filter((r) => r.votes === top);
    const item: PollPanelItem = {
      ...summary,
      id: p.id,
      body: p.body,
      publishedAt: p.published_at,
      delivered: p.delivered,
      leader: top > 0 && leaders.length === 1 ? { label: leaders[0].label, pct: leaders[0].pct } : null,
      previousParticipationPct: previous,
    };
    previous = summary.participationPct;

    const key = belemMonthKey(p.published_at);
    const bucket = key === thisMonth ? month : key === lastMonth ? previousMonth : null;
    if (bucket) {
      bucket.polls += 1;
      bucket.votes += summary.total;
    }
    return item;
  });

  const last = chronological.at(-1);
  return {
    items: chronological.reverse(),
    latest: last ? { participationPct: last.participationPct, previousParticipationPct: last.previousParticipationPct } : null,
    month,
    previousMonth,
  };
}
