import { getProtocolScale } from "@/lib/protocol-assessments";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { computeVisitStatus, type PlaygroundVisitStatus } from "./status.ts";
import { latestItemEntries } from "./snapshot.ts";
import { fetchAll } from "./fetch-all.ts";
import { PROTOCOL_LABEL } from "@/lib/protocol-catalog";
import type { Supa } from "@/lib/supa";

type PlaygroundDetailItem = {
  code: string;
  description: string;
  score: number;
  scoreLabel: string;
  authorName: string;
  authorSpecialty: string | null;
  visitNo: number | null;
  /** Quantas vezes o item foi corrigido (entradas depois da primeira). */
  revisions: number;
};

export type PlaygroundDetailSeries = {
  id: string;
  status: string;
  protocols: string[];
  totalVisits: number;
  locationName: string;
  concludedAt: string | null;
  concludedByName: string | null;
  visits: {
    visitNo: number;
    scheduledStart: string;
    status: PlaygroundVisitStatus;
    entryCount: number;
    authors: string[];
  }[];
  /** `domain` é o título na tela; `area` e `protocol` são o domínio e o protocolo do item. */
  domains: { domain: string; area: string; protocol: string; items: PlaygroundDetailItem[] }[];
  evolutions: { visitNo: number | null; text: string; authorName: string; authorSpecialty: string | null; savedAt: string }[];
};

/** Fichas de avaliação em ambiente naturalístico de um paciente, para o prontuário (somente leitura). */
export async function getPlaygroundDetail(supabase: Supa, patientId: string): Promise<PlaygroundDetailSeries[]> {
  const { data: seriesRows } = await supabase
    .from("playground_series")
    .select("*")
    .eq("patient_id", patientId)
    .in("status", ["liberada", "concluida"])
    .order("created_at", { ascending: false });
  const series = seriesRows ?? [];
  if (series.length === 0) return [];
  const seriesIds = series.map((s) => s.id);

  const [{ data: visitRows }, entries, { data: locationRows }] = await Promise.all([
    supabase.from("playground_visits").select("*").in("series_id", seriesIds).order("visit_no"),
    fetchAll((from, to) =>
      supabase.from("playground_entries").select("*").in("series_id", seriesIds).order("saved_at").order("id").range(from, to),
    ),
    supabase.from("playground_locations").select("id, name").in("id", [...new Set(series.map((s) => s.location_id))]),
  ]);
  const visits = visitRows ?? [];
  const itemIds = [...new Set(entries.map((e) => e.protocol_item_id).filter((i): i is string => !!i))];
  const itemRows = [];
  for (let i = 0; i < itemIds.length; i += 200) {
    const { data } = await supabase
      .from("protocol_items")
      .select("id, protocol_id, domain, item_code, description, sort_order, protocols(name, scale)")
      .in("id", itemIds.slice(i, i + 200));
    itemRows.push(...(data ?? []));
  }
  const itemById = new Map(
    itemRows.map((i) => {
      const protocol = Array.isArray(i.protocols) ? i.protocols[0] : i.protocols;
      const name = protocol?.name ?? "";
      return [i.id, { ...i, protocolName: name, protocolLabel: PROTOCOL_LABEL[name] ?? name, scale: getProtocolScale(protocol?.scale) }];
    }),
  );
  const locationById = new Map((locationRows ?? []).map((l) => [l.id, l.name]));
  const now = new Date();

  return series.map((s) => {
    const own = entries.filter((e) => e.series_id === s.id);
    const ownVisits = visits.filter((v) => v.series_id === s.id);
    const visitNoById = new Map(ownVisits.map((v) => [v.id, v.visit_no]));

    const latest = latestItemEntries(
      own.map((e) => ({
        kind: e.kind as "item" | "evolution",
        protocolItemId: e.protocol_item_id,
        score: e.score,
        savedAt: e.saved_at,
        entry: e,
      })),
    );
    const domains: PlaygroundDetailSeries["domains"] = [];
    const ordered = [...latest.values()]
      .filter((l) => l.score !== null && itemById.has(l.protocolItemId as string))
      .sort((a, b) => {
        const x = itemById.get(a.protocolItemId!)!;
        const y = itemById.get(b.protocolItemId!)!;
        return x.protocolLabel.localeCompare(y.protocolLabel) || x.sort_order - y.sort_order;
      });
    const protocols = [...new Set(ordered.map((l) => itemById.get(l.protocolItemId!)!.protocolLabel))];
    for (const l of ordered) {
      const item = itemById.get(l.protocolItemId as string)!;
      // Com mais de um protocolo na ficha, o grupo diz de qual ele é.
      const label = protocols.length > 1 ? `${item.protocolLabel} · ${item.domain}` : item.domain;
      let group = domains.find((d) => d.domain === label);
      if (!group) {
        group = { domain: label, area: item.domain, protocol: item.protocolName, items: [] };
        domains.push(group);
      }
      const score = l.score as number;
      group.items.push({
        code: item.item_code,
        description: item.description,
        score,
        scoreLabel: item.scale.labels[score] ?? String(score),
        authorName: l.entry.author_name_snapshot,
        authorSpecialty: l.entry.author_specialty_snapshot,
        visitNo: visitNoById.get(l.entry.visit_id) ?? null,
        revisions: own.filter((e) => e.kind === "item" && e.protocol_item_id === l.protocolItemId).length - 1,
      });
    }

    return {
      id: s.id,
      status: s.status,
      protocols,
      totalVisits: s.total_visits,
      locationName: locationById.get(s.location_id) ?? "",
      concludedAt: s.concluded_at,
      concludedByName: s.concluded_by_name,
      visits: ownVisits
        .filter((v) => !v.cancelled_at)
        .map((v) => {
          const visitEntries = own.filter((e) => e.visit_id === v.id);
          return {
            visitNo: v.visit_no,
            scheduledStart: v.scheduled_start,
            status: computeVisitStatus(
              {
                scheduledStart: v.scheduled_start,
                durationMin: v.duration_min,
                arrivedAt: v.arrived_at,
                leftAt: v.left_at,
                cancelledAt: v.cancelled_at,
                firstEntryAt: visitEntries[0]?.saved_at ?? null,
              },
              now,
              CLINIC_TIMEZONE,
            ),
            entryCount: visitEntries.length,
            authors: [...new Set(visitEntries.map((e) => e.author_name_snapshot))],
          };
        }),
      domains,
      evolutions: own
        .filter((e) => e.kind === "evolution" && e.text)
        .map((e) => ({
          visitNo: visitNoById.get(e.visit_id) ?? null,
          text: e.text as string,
          authorName: e.author_name_snapshot,
          authorSpecialty: e.author_specialty_snapshot,
          savedAt: e.saved_at,
        })),
    };
  });
}
