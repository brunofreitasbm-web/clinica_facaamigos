import { normalizeSearchText } from "../text-normalize.ts";

export type IndexSeriesInput = {
  id: string;
  patientId: string;
  patientName: string;
  status: "liberada" | "concluida";
  totalVisits: number;
  locationName: string;
  concludedAt: string | null;
};
export type IndexVisitInput = {
  id: string;
  seriesId: string;
  visitNo: number;
  scheduledStart: string;
  cancelledAt: string | null;
};
export type IndexEntryInput = { seriesId: string; visitId: string; authorName: string; savedAt: string; protocolLabel?: string | null };

export type PlaygroundAssessmentRow = {
  seriesId: string;
  patientId: string;
  patientName: string;
  status: "liberada" | "concluida";
  statusLabel: string;
  protocols: string[];
  locationName: string;
  visitsDone: number;
  totalVisits: number;
  lastVisitAt: string | null;
  evaluators: string[];
  concludedAt: string | null;
};

/**
 * Uma linha por série liberada ou concluída (rascunho e cancelada ficam de
 * fora). Em andamento primeiro, pela atividade mais recente; concluídas depois,
 * pela data de conclusão. "Visitas feitas" = visitas não canceladas que já têm
 * algum preenchimento.
 */
export function buildPlaygroundAssessmentIndex(input: {
  series: IndexSeriesInput[];
  visits: IndexVisitInput[];
  entries: IndexEntryInput[];
}): PlaygroundAssessmentRow[] {
  const rows = input.series
    .filter((s) => s.status === "liberada" || s.status === "concluida")
    .map((s) => {
      const visits = input.visits.filter((v) => v.seriesId === s.id && !v.cancelledAt);
      const entries = input.entries.filter((e) => e.seriesId === s.id);
      const filledVisitIds = new Set(entries.map((e) => e.visitId));
      const lastVisitAt = visits.reduce<string | null>(
        (acc, v) => (acc === null || v.scheduledStart > acc ? v.scheduledStart : acc),
        null,
      );
      return {
        seriesId: s.id,
        patientId: s.patientId,
        patientName: s.patientName,
        status: s.status,
        statusLabel: s.status === "concluida" ? "Concluída" : "Em andamento",
        protocols: [...new Set(entries.flatMap((e) => (e.protocolLabel ? [e.protocolLabel] : [])))].sort(),
        locationName: s.locationName,
        visitsDone: visits.filter((v) => filledVisitIds.has(v.id)).length,
        totalVisits: s.totalVisits,
        lastVisitAt,
        evaluators: [...new Set(entries.map((e) => e.authorName))].sort((a, b) => a.localeCompare(b, "pt-BR")),
        concludedAt: s.concludedAt,
      } satisfies PlaygroundAssessmentRow;
    });

  const rank = (r: PlaygroundAssessmentRow) => (r.status === "liberada" ? 0 : 1);
  const recency = (r: PlaygroundAssessmentRow) => (r.status === "concluida" ? r.concludedAt : r.lastVisitAt) ?? "";
  return rows.sort((a, b) => rank(a) - rank(b) || recency(b).localeCompare(recency(a)));
}

/** Busca por nome da criança, sem acento nem caixa. Texto vazio devolve tudo. */
export function filterAssessmentIndex(rows: PlaygroundAssessmentRow[], query: string | null | undefined): PlaygroundAssessmentRow[] {
  const needle = normalizeSearchText(query ?? "");
  if (!needle) return rows;
  return rows.filter((r) => normalizeSearchText(r.patientName).includes(needle));
}
