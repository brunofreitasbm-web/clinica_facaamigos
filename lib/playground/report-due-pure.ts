import { CLINIC_TIMEZONE } from "@/lib/constants";

export type ReportDueInput = {
  patientId: string;
  patientName: string;
  /** Início da sessão de devolutiva agendada. */
  startsAt: string;
  /** Série do Playground cujo relatório será emitido (a mais recente da criança). */
  seriesId: string | null;
};

export type ReportDueItem = ReportDueInput & { seriesId: string };

/**
 * Devolutivas agendadas cujo relatório de avaliação ainda não foi emitido.
 * Uma criança aparece uma vez (a sessão mais próxima), em ordem de data.
 * Sem série no Playground não há o que emitir, então fica de fora.
 */
export function pickReportDue(rows: ReportDueInput[], withReport: ReadonlySet<string>): ReportDueItem[] {
  const byPatient = new Map<string, ReportDueItem>();
  for (const r of [...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    if (!r.seriesId || withReport.has(r.patientId) || byPatient.has(r.patientId)) continue;
    byPatient.set(r.patientId, { ...r, seriesId: r.seriesId });
  }
  return [...byPatient.values()];
}

export function reportDueTitle(count: number): string {
  return count === 1
    ? "1 relatório de avaliação para emitir antes da devolutiva"
    : `${count} relatórios de avaliação para emitir antes da devolutiva`;
}

const fmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: CLINIC_TIMEZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** "qui., 18/12, 14:30" no fuso da clínica. */
export function formatDevolutivaWhen(iso: string): string {
  return fmt.format(new Date(iso));
}

/** Terapeuta avaliador e supervisão. O gestor não recebe este aviso. */
export function canSeeReportDueNotice(role: string | null | undefined, isEvaluator: boolean): boolean {
  return role === "supervisor" || (role === "terapeuta" && isEvaluator);
}
