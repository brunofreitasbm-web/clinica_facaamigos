import type { PatientPill, PillTone } from "@/lib/patient-pills-pure";
import type { PatientPanel } from "../patient-queue";

/** Vermelho = agir hoje, âmbar = falta algo, azul = em andamento. */
const TONE_STYLE: Record<PillTone, { pill: string; dot: string }> = {
  urgent: { pill: "bg-status-negative-soft text-status-negative-text", dot: "bg-status-negative-text" },
  missing: { pill: "bg-status-pending-soft text-status-pending-text", dot: "bg-status-pending-text" },
  progress: { pill: "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300", dot: "bg-sky-600 dark:bg-sky-400" },
};

/** O que falta resolver neste paciente, com a ação no próprio painel (sem trocar de tela). */
export function PendenciesSection({ pills, panels }: { pills: PatientPill[]; panels: PatientPanel[] }) {
  return (
    <section id="pendencias" className="scroll-mt-6 space-y-3">
      <h2 className="m-0 text-base font-semibold text-ink">
        {pills.length === 0 ? "Sem pendências" : `${pills.length} ${pills.length === 1 ? "pendência" : "pendências"} para resolver`}
      </h2>
      {pills.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 lg:grid-cols-2 2xl:grid-cols-3">
          {pills.map((pill) => {
            const tone = TONE_STYLE[pill.tone];
            return (
              <li key={pill.key} className="flex items-center gap-2 text-sm text-ink">
                <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ${tone.pill}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
                  {pill.label}
                </span>
                <span className="text-ink-soft">{pill.detail}</span>
              </li>
            );
          })}
        </ul>
      )}
      {panels.map((panel) => (
        <div key={panel.id} className="rounded-lg border border-paper-line-strong bg-paper-surface p-4">
          <h3 className="m-0 mb-3 text-[13px] font-semibold uppercase tracking-wide text-ink-soft">{panel.label}</h3>
          {panel.node}
        </div>
      ))}
    </section>
  );
}
