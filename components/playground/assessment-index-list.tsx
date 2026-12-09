import Link from "next/link";
import { Search } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import type { PlaygroundAssessmentRow } from "@/lib/playground/assessment-index-pure";
import { formatBirthDateBr } from "@/lib/playground/display";
import { SearchAsYouTypeInput } from "@/components/search-as-you-type-input";
import { EmitReportButton } from "@/components/playground/emit-report-button";

const fmtDay = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit" });
const day = (iso: string | null) => (iso ? fmtDay.format(new Date(iso)) : "");

/**
 * Lista das avaliações em ambiente naturalístico por criança. A linha inteira é o link
 * (ação primária: abrir a ficha). Status, progresso e avaliadores ficam em
 * linha secundária.
 */
export function PlaygroundAssessmentIndexList({
  rows,
  query,
  totalCount,
  hrefPrefix,
  canEmit = false,
}: {
  rows: PlaygroundAssessmentRow[];
  query: string;
  totalCount: number;
  hrefPrefix?: string;
  /** Mostra "Emitir relatório em PDF" (supervisão e gestor; o servidor confere). */
  canEmit?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-2.5 text-ink-faint" size={16} />
        <SearchAsYouTypeInput initialValue={query} placeholder="Buscar criança ou responsável..." className="input pl-9 text-sm" />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border p-6 text-sm text-ink-faint" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
          {totalCount === 0
            ? "Nenhuma avaliação liberada ainda."
            : "Nenhuma criança encontrada com esse nome. Limpe a busca para ver todas."}
        </p>
      ) : (
        <ul
          className="m-0 flex list-none flex-col divide-y rounded-xl border p-0 shadow-sm"
          style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}
        >
          {rows.map((r) => {
            const birthBr = formatBirthDateBr(r.birthDate);
            const identityMeta = [
              r.guardianName ? `Resp.: ${r.guardianName}` : null,
              birthBr ? `Nasc.: ${birthBr}` : null,
            ].filter(Boolean);
            return (
              <li key={r.seriesId} className="flex flex-wrap items-center">
                <Link
                  href={hrefPrefix ? `${hrefPrefix}/${r.patientId}` : `/terapeuta/paciente/${r.patientId}/playground`}
                  className="flex min-h-[56px] min-w-0 flex-1 basis-64 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 no-underline hover:bg-neutral-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{r.patientName}</div>
                    {identityMeta.length > 0 && <div className="truncate text-xs text-ink-soft">{identityMeta.join(" · ")}</div>}
                    <div className="text-xs text-ink-faint">
                      {r.locationName ? `${r.locationName} · ` : ""}
                      {r.protocols.length > 0 ? `${r.protocols.join(", ")} · ` : ""}
                      {r.visitsDone} de {r.totalVisits} visitas
                      {r.lastVisitAt ? ` · última ${day(r.lastVisitAt)}` : ""}
                      {r.evaluators.length > 0 ? ` · ${r.evaluators.join(", ")}` : ""}
                    </div>
                  </div>
                  <span className={`tag-status ${r.status === "concluida" ? "st-realizada" : "st-agendada"}`}>{r.statusLabel}</span>
                </Link>
                {canEmit && r.visitsDone > 0 && (
                  <div className="px-4 pb-3 sm:py-3 sm:pl-0">
                    <EmitReportButton seriesId={r.seriesId} patientName={r.patientName} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
