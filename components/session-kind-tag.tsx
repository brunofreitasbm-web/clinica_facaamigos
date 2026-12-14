import { classifyAppointmentKind, KIND_STYLE, THERAPIST_KIND_LABEL } from "@/lib/appointment-status-style";

/** Selo colorido na área do Terapeuta: Anamnese, Devolutiva e Sessão avulsa. Terapia recorrente não leva selo. */
export function SessionKindTag({
  isEvaluation,
  isProvisional,
  isPatientFeedback,
  discipline,
}: {
  isEvaluation: boolean;
  isProvisional: boolean;
  isPatientFeedback?: boolean;
  discipline: string;
}) {
  const kind = classifyAppointmentKind({ isEvaluation, isProvisional, isPatientFeedback, discipline });
  const label = THERAPIST_KIND_LABEL[kind];
  if (!label) return null;
  const s = KIND_STYLE[kind];
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold"
      style={{ background: s.bg, color: s.text, border: `1px solid ${s.border}` }}
    >
      {s.swatch} {label}
    </span>
  );
}
