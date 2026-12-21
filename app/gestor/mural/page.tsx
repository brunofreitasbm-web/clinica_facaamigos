import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { nextTuesdayAt10 } from "@/lib/mural-broadcast-pure";
import { participationComparison, pollSummary } from "@/lib/mural-poll-pure";
import { MuralManager, type BroadcastItem } from "./mural-manager";

export const dynamic = "force-dynamic";

const LIST_LIMIT = 60;

/** "2027-01-12T10:00" no horário de Belém (UTC-3), para o campo de data e hora. */
function toBelemInput(d: Date): string {
  return new Date(d.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export default async function GestorMuralPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = (await createClient()) as any; // tabelas novas fora de lib/database.types.ts
  const [{ data: rows }, { data: counts }, { data: pollVotes }] = await Promise.all([
    supabase
      .from("family_broadcasts")
      .select("id, body, scheduled_for, status, published_at, poll_options, track_position, track_gap_days")
      .order("scheduled_for", { ascending: true })
      .limit(LIST_LIMIT),
    supabase.rpc("family_broadcast_delivery_counts"),
    supabase.rpc("family_poll_results"),
  ]);

  const countById = new Map<string, { delivered: number; emailed: number }>(
    ((counts ?? []) as { broadcast_id: string; delivered: number; emailed: number }[]).map((c) => [
      c.broadcast_id,
      { delivered: c.delivered, emailed: c.emailed },
    ]),
  );
  const votesById = new Map<string, { option_index: number; votes: number }[]>();
  for (const v of (pollVotes ?? []) as { broadcast_id: string; option_index: number; votes: number }[]) {
    const list = votesById.get(v.broadcast_id) ?? [];
    list.push({ option_index: v.option_index, votes: v.votes });
    votesById.set(v.broadcast_id, list);
  }

  // Participação da enquete anterior já publicada (as linhas vêm em ordem de data).
  let previousParticipation: number | null = null;
  const items: BroadcastItem[] = [];
  for (const r of (rows ?? []) as Omit<BroadcastItem, "delivered" | "emailed" | "poll">[]) {
    const c = countById.get(r.id);
    const item: BroadcastItem = { ...r, delivered: c?.delivered ?? 0, emailed: c?.emailed ?? 0, poll: null };
    // Enquete da trilha não vira "publicada": tem placar assim que a 1ª família recebe.
    if (r.poll_options && (r.status === "publicada" || (r.track_position !== null && r.published_at))) {
      const summary = pollSummary(r.poll_options, votesById.get(r.id) ?? [], item.delivered);
      item.poll = {
        rows: summary.rows,
        total: summary.total,
        participationPct: summary.participationPct,
        comparison: participationComparison(summary.participationPct, previousParticipation),
      };
      previousParticipation = summary.participationPct;
    }
    items.push(item);
  }

  return (
    <PageContainer>
      <PageHeader title="Mural da família" hideTitle />
      <MuralManager
        items={items.filter((i) => i.track_position === null)}
        track={items.filter((i) => i.track_position !== null).sort((a, b) => (a.track_position ?? 0) - (b.track_position ?? 0))}
        defaultWhen={toBelemInput(nextTuesdayAt10(new Date()))} />
    </PageContainer>
  );
}
