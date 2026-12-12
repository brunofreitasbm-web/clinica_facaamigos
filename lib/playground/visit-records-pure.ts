import type { PlaygroundDetailSeries } from "./detail.ts";

export type NaturalisticVisitRecord = {
  key: string;
  scheduledStart: string;
  visitNo: number;
  totalVisits: number;
  locationName: string;
  authors: string[];
  groups: { domain: string; items: { code: string; description: string; scoreLabel: string; authorName: string; authorSpecialty: string | null }[] }[];
  evolutions: { text: string; authorName: string; authorSpecialty: string | null; savedAt: string }[];
};

/**
 * Uma entrada por visita com registro, da mais recente para a mais antiga.
 * shortcut: item corrigido em visita posterior aparece só na visita da última correção (a base guarda o último valor por item).
 */
export function playgroundVisitRecords(series: PlaygroundDetailSeries[]): NaturalisticVisitRecord[] {
  return series
    .flatMap((s) =>
      s.visits
        .filter((v) => v.entryCount > 0)
        .map((v) => ({
          key: `${s.id}:${v.visitNo}`,
          scheduledStart: v.scheduledStart,
          visitNo: v.visitNo,
          totalVisits: s.totalVisits,
          locationName: s.locationName,
          authors: v.authors,
          groups: s.domains
            .map((d) => ({ domain: d.domain, items: d.items.filter((i) => i.visitNo === v.visitNo) }))
            .filter((g) => g.items.length > 0),
          evolutions: s.evolutions.filter((e) => e.visitNo === v.visitNo),
        })),
    )
    .sort((a, b) => b.scheduledStart.localeCompare(a.scheduledStart));
}
