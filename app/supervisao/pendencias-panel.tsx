"use client";

import { useState } from "react";
import Link from "next/link";
import { PENDING_STAGES, type PendingItem, type PendingOwner } from "@/lib/journey-pending-pure";

const OWNERS: PendingOwner[] = ["Recepção", "Terapeuta avaliador", "Terapeuta", "Supervisão"];

/** Pendências da jornada do paciente, por etapa, com o responsável e há quantos dias está parado. */
export function PendenciasPanel({ items }: { items: PendingItem[] }) {
  const [owner, setOwner] = useState<PendingOwner | null>(null);
  const shown = owner ? items.filter((i) => i.owner === owner) : items;

  if (items.length === 0) {
    return <p className="text-sm text-ink-faint">Nenhuma pendência — jornada dos pacientes em dia.</p>;
  }

  return (
    <section className="flex flex-col gap-8">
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
          <div key={stage.key}>
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-2">
              {stage.label} · {rows.length}
            </h6>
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
                    <span className="tabular-figure" style={{ color: i.late ? "var(--status-falta)" : undefined }}>
                      {i.stage === "reuniao_devolutiva" && !i.late ? `${i.daysStuck} dias da anamnese` : `há ${i.daysStuck} dia(s)`}
                    </span>
                    {i.patientId ? (
                      <Link href={`/supervisao/prontuario-unificado?p=${i.patientId}`} className="btn btn-ghost no-underline">
                        {i.action}
                      </Link>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
