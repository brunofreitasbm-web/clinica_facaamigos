"use client";

import { useState } from "react";
import Link from "next/link";
import { PENDING_STAGES, type PendingItem, type PendingOwner } from "@/lib/journey-pending-pure";
import { DocumentRequestsSection } from "./document-requests-section";

/** Avaliação sem data ou parada vai para a Agenda 1ª Avaliação; o resto abre o prontuário. */
const hrefOf = (i: PendingItem) =>
  i.stage === "avaliacao_pendente" || i.stage === "agendar_avaliacao"
    ? "/supervisao?tab=agenda1a"
    : i.patientId
      ? `/supervisao/prontuario-unificado?p=${i.patientId}`
      : null;

const OWNERS: PendingOwner[] = ["Recepção", "Terapeuta avaliador", "Terapeuta", "Supervisão"];

/** Pendências da jornada do paciente, por etapa, com o responsável e há quantos dias está parado. */
export function PendenciasPanel({ items }: { items: PendingItem[] }) {
  const [owner, setOwner] = useState<PendingOwner | null>(null);
  const shown = owner ? items.filter((i) => i.owner === owner) : items;

  if (items.length === 0) {
    return (
      <section className="flex flex-col gap-6">
        <DocumentRequestsSection />
        <p className="text-sm text-ink-faint">Nenhuma pendência — jornada dos pacientes em dia.</p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-8">
      <DocumentRequestsSection />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por responsável">
        {[null, ...OWNERS].map((o) => {
          const n = o ? items.filter((i) => i.owner === o).length : items.length;
          if (o && n === 0) return null;
          return (
            <button
              key={o ?? "todos"}
              type="button"
              aria-pressed={owner === o}
              onClick={() => setOwner(o)}
              className={owner === o ? "btn btn-primary text-xs" : "btn btn-secondary text-xs"}
            >
              {o ?? "Todos"} · {n}
            </button>
          );
        })}
      </div>

      {PENDING_STAGES.map((stage) => {
        const rows = shown.filter((i) => i.stage === stage.key);
        if (rows.length === 0) return null;
        return (
          <details key={stage.key} className="group">
            <summary
              className="mb-2 flex cursor-pointer list-none items-center gap-2 text-sm font-semibold"
              style={{ color: "var(--color-accent-2-600)" }}
            >
              <span aria-hidden className="transition-transform group-open:rotate-90">▸</span>
              {stage.label} · {rows.length}
            </summary>
            <div className="flex flex-col">
              {rows.map((i) => (
                <div
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
                  style={{ borderColor: "var(--color-divider)" }}
                >
                  <div className="min-w-0">
                    <div className="font-medium">{i.patientName}</div>
                    {i.detail ? <div className="text-ink-soft">{i.detail}</div> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-ink-soft">{i.ownerName ? `${i.owner}: ${i.ownerName}` : i.owner}</span>
                    {hrefOf(i) ? (
                      <Link href={hrefOf(i)!} className="btn btn-ghost no-underline">
                        {i.action}
                      </Link>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </details>
        );
      })}
    </section>
  );
}
