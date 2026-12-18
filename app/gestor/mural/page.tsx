import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { nextTuesdayAt10 } from "@/lib/mural-broadcast-pure";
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
  const [{ data: rows }, { data: counts }] = await Promise.all([
    supabase
      .from("family_broadcasts")
      .select("id, body, scheduled_for, status, published_at")
      .order("scheduled_for", { ascending: true })
      .limit(LIST_LIMIT),
    supabase.rpc("family_broadcast_delivery_counts"),
  ]);

  const countById = new Map<string, { delivered: number; emailed: number }>(
    ((counts ?? []) as { broadcast_id: string; delivered: number; emailed: number }[]).map((c) => [
      c.broadcast_id,
      { delivered: c.delivered, emailed: c.emailed },
    ]),
  );

  const items: BroadcastItem[] = ((rows ?? []) as Omit<BroadcastItem, "delivered" | "emailed">[]).map((r) => ({
    ...r,
    delivered: countById.get(r.id)?.delivered ?? 0,
    emailed: countById.get(r.id)?.emailed ?? 0,
  }));

  return (
    <PageContainer>
      <PageHeader title="Mural da família" hideTitle />
      <MuralManager items={items} defaultWhen={toBelemInput(nextTuesdayAt10(new Date()))} />
    </PageContainer>
  );
}
