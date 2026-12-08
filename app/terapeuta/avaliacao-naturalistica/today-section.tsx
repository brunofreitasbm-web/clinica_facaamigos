import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { VISIT_STATUS_LABEL } from "@/lib/playground/status";
import { getTodayEvaluations } from "./today";

const fmtTime = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, hour: "2-digit", minute: "2-digit" });

/** Fila do dia na home do terapeuta: um toque abre a ficha. Sem visita, não aparece. */
export async function TodayEvaluationsSection() {
  const rows = await getTodayEvaluations();
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="avaliacoes-naturalisticas">
      <h6 id="avaliacoes-naturalisticas" style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
        Avaliação em Ambiente Naturalístico hoje
      </h6>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <li key={r.visitId}>
            <Link
              href={`/terapeuta/avaliacao-naturalistica/${r.visitId}`}
              className="flex min-h-[56px] items-center gap-3 border-b py-3 text-base no-underline"
              style={{ borderColor: "var(--color-divider)" }}
            >
              <span className="tabular-figure font-semibold text-ink">{fmtTime.format(new Date(r.scheduledStart))}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">{r.patientName}</span>
                <span className="block text-sm text-ink-faint">{r.locationName}</span>
              </span>
              <span className="tag-status st-agendada">{VISIT_STATUS_LABEL[r.status]}</span>
              <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
