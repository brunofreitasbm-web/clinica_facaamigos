import Link from "next/link";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { KpiCard, KpiComparisonLine } from "@/components/kpi-card";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { computeVariation } from "@/lib/kpi-variation";
import { buildPollPanel, type PollVote, type PublishedPoll } from "@/lib/enquetes-painel-pure";

export const dynamic = "force-dynamic";

const LIST_LIMIT = 50;
const PP = { reference: "enquete anterior", mode: "abs", unit: " p.p." } as const;
const MES = { reference: "mês anterior" } as const;

/**
 * Gestão > Visão geral > Enquetes: o retorno quantitativo das famílias nas enquetes
 * do mural, para aprimorar a clínica. Só placar agregado (family_poll_results);
 * ninguém vê quem votou em quê. Criar ou pausar enquete continua em Mural da família.
 */
export default async function GestorEnquetesPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = (await createClient()) as any; // tabelas fora de lib/database.types.ts
  const [{ data: rows }, { data: counts }, { data: votes }] = await Promise.all([
    supabase
      .from("family_broadcasts")
      .select("id, body, published_at, poll_options")
      .not("published_at", "is", null) // calendário geral publicado ou enquete da trilha já entregue
      .not("poll_options", "is", null)
      .order("published_at", { ascending: false })
      .limit(LIST_LIMIT),
    supabase.rpc("family_broadcast_delivery_counts"),
    supabase.rpc("family_poll_results"),
  ]);

  const delivered = new Map<string, number>(
    ((counts ?? []) as { broadcast_id: string; delivered: number }[]).map((c) => [c.broadcast_id, c.delivered]),
  );
  const polls: PublishedPoll[] = ((rows ?? []) as Omit<PublishedPoll, "delivered">[])
    .filter((r) => r.published_at && r.poll_options)
    .map((r) => ({ ...r, delivered: delivered.get(r.id) ?? 0 }));
  const panel = buildPollPanel(polls, (votes ?? []) as PollVote[], new Date());

  const newPoll = (
    <Link href="/gestor/mural" className="btn">
      Criar enquete
    </Link>
  );

  return (
    <PageContainer>
      <PageHeader title="Enquetes das famílias" actions={newPoll} />

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          variant="plain"
          size="md"
          label="Participação na última enquete"
          value={panel.latest ? `${panel.latest.participationPct}%` : "–"}
          caption="das famílias que receberam"
          comparison={computeVariation(panel.latest?.participationPct, panel.latest?.previousParticipationPct, PP)}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Votos no mês"
          value={panel.month.votes}
          comparison={computeVariation(panel.month.votes, panel.previousMonth.votes, MES)}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Enquetes publicadas no mês"
          value={panel.month.polls}
          comparison={computeVariation(panel.month.polls, panel.previousMonth.polls, MES)}
        />
      </div>

      {panel.items.length === 0 ? (
        <div className="mt-4 rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink">
          Nenhuma enquete publicada ainda. <Link href="/gestor/mural" className="underline">Criar enquete no Mural da família</Link>
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-2" aria-label="Resultado por enquete">
          {panel.items.map((item) => (
            <li key={item.id} className="rounded-lg border border-neutral-200 bg-white">
              <details>
                <summary className="flex cursor-pointer flex-col gap-1 p-4">
                  <span className="text-xs text-ink-muted">
                    {new Date(item.publishedAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                  </span>
                  <span className="line-clamp-2 text-sm font-semibold text-ink">{item.body}</span>
                  <span className="text-sm text-ink">
                    {item.leader ? `Mais votada: ${item.leader.label} (${item.leader.pct}%)` : item.total > 0 ? "Empate entre as mais votadas" : "Sem votos ainda"}
                    {" · "}
                    <span className="tabular-figure">
                      {item.total} de {item.delivered} famílias ({item.participationPct}%)
                    </span>
                  </span>
                  <KpiComparisonLine comparison={computeVariation(item.participationPct, item.previousParticipationPct, PP)} />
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
                        <div className="h-2 rounded-full" style={{ width: `${row.pct}%`, background: "var(--color-accent)" }} />
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
