import type { PatientPill } from "@/lib/patient-pills-pure";
import type { PatientPanel } from "../patient-queue";
import { PendencyList } from "./pendency-list";

/** O que falta resolver neste paciente, com a ação no próprio painel (sem trocar de tela). */
export function PendenciesSection({ patientId, pills, panels }: { patientId: string; pills: PatientPill[]; panels: PatientPanel[] }) {
  return (
    <section id="pendencias" className="scroll-mt-6 space-y-3">
      <h2 className="m-0 text-base font-semibold text-ink">
        {pills.length === 0 ? "Sem pendências" : `${pills.length} ${pills.length === 1 ? "pendência" : "pendências"} para resolver`}
      </h2>
      {pills.length > 0 && <PendencyList patientId={patientId} pills={pills} />}
      {panels.map((panel) => (
        <div key={panel.id} className="rounded-lg border border-paper-line-strong bg-paper-surface p-4">
          <h3 className="m-0 mb-3 text-[13px] font-semibold uppercase tracking-wide text-ink-soft">{panel.label}</h3>
          {panel.node}
        </div>
      ))}
    </section>
  );
}
