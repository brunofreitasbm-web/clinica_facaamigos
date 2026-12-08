import { CLINIC_TIMEZONE } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { JOURNEY_STEPS } from "@/lib/patient-journey-pure";
import type { PatientJourneyDetail } from "@/lib/patient-journey";

/** Linha do tempo do particular: barras na linha, datas ao expandir (sem JS). */
export function JourneyTimeline({ detail, firstSessionAt }: { detail: PatientJourneyDetail; firstSessionAt: string | null }) {
  const { journey } = detail;
  const when = (iso: string | null) => (iso ? fmtDateTime(iso, CLINIC_TIMEZONE) : null);
  const dates: Record<number, string | null> = {
    2: when(detail.evaluationAt),
    5: detail.planApprovedAt ? `PTS aprovado em ${when(detail.planApprovedAt)}` : null,
  };
  // Particular não tem autorização do plano nem guia.
  const waived = (n: number) => detail.particular && (n === 1 || n === 4);
  const done = (n: number) => n < journey.step || journey.key === "ativo";

  return (
    <details>
      <summary className="cursor-pointer list-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span className="flex items-center gap-1" aria-hidden>
          {JOURNEY_STEPS.map((s) => (
            <span
              key={s.n}
              className={`h-2 w-6 rounded-full ${
                waived(s.n) ? "bg-neutral-100" : done(s.n) ? "bg-status-positive" : s.n === journey.step ? "bg-accent" : "bg-neutral-200"
              }`}
            />
          ))}
        </span>
        <span className="mt-1 block text-xs font-semibold text-ink">{journey.label}</span>
      </summary>
      <ol className="mt-2 flex flex-col gap-1 text-xs text-ink-soft">
        {JOURNEY_STEPS.map((s) => (
          <li key={s.n}>
            <span aria-hidden>{waived(s.n) ? "–" : done(s.n) ? "✓" : s.n === journey.step ? "●" : "○"}</span> {s.label}
            {waived(s.n) ? " (não se aplica)" : dates[s.n] ? ` · ${dates[s.n]}` : ""}
          </li>
        ))}
        {firstSessionAt && <li>✓ 1ª sessão · {when(firstSessionAt)}</li>}
        {journey.detail && <li>{journey.detail}</li>}
      </ol>
    </details>
  );
}
