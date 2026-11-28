"use client";

import Link from "next/link";
import { chatHref } from "@/lib/atendimento/chat-deep-link-pure";
import { waitLabel, type FilaItem } from "@/lib/fila/fila-model-pure";
import { InteressadoGuideAction } from "../pacientes/pendencias/interessado-guide-action";
import { MoveToLastButton } from "../pacientes/pendencias/move-to-last-button";
import { ReassignOwnerButton } from "../pacientes/pendencias/reassign-owner-button";

/**
 * Detalhe do paciente cadastrado direto pela recepção (sem rascunho de WhatsApp). Uma ação primária:
 * lançar a guia autorizada; "É particular" é a secundária. Documentos ficam a um clique, na ficha.
 */
export function FilaPatientPanel({
  item,
  owners,
  nowMs,
}: {
  item: FilaItem;
  owners: { id: string; full_name: string }[];
  nowMs: number;
}) {
  const headline = [
    item.guardian ? `Responsável: ${item.guardian}` : null,
    item.plan,
    `na fila ${waitLabel(item.createdAt, nowMs, false)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="m-0 break-words font-[var(--font-display)] text-[28px] font-semibold leading-tight text-ink">{item.child}</h2>
          <p className="m-0 mt-1 text-base text-ink-soft">{headline}</p>
        </div>
        <MoveToLastButton itemId={item.id} patientName={item.child} isPostponed={item.postponed} />
      </div>

      {item.patientId && (
        <section aria-label="Próximo passo" className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-[var(--color-accent)] bg-[var(--color-accent-100)] p-5">
          <h3 className="m-0 text-[19px] font-extrabold text-ink">{item.step.title}</h3>
          <p className="m-0 text-base text-ink">{item.step.description}</p>
          <InteressadoGuideAction patientId={item.patientId} patientName={item.child} />
        </section>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-paper-line pt-4 text-[15px]">
        {item.patientId && (
          <Link
            href={`/recepcao/pacientes/${item.patientId}`}
            className="inline-flex min-h-10 items-center font-semibold text-[var(--color-accent)]"
          >
            Anexar documentos no prontuário
          </Link>
        )}
        {item.phone && (
          <Link href={chatHref({ phone: item.phone })} className="inline-flex min-h-10 items-center font-semibold text-[var(--color-accent)]">
            Abrir conversa no Chat
          </Link>
        )}
        <span className="flex items-center gap-2 text-ink-soft">
          Responsável: <strong className="text-ink">{item.assignedToName ?? "sem dono"}</strong>
          {owners.length > 0 && <ReassignOwnerButton itemId={item.id} currentAssigneeId={item.assignedToId} candidates={owners} />}
        </span>
      </div>
    </div>
  );
}
