import Link from "next/link";
import { Search } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import type { PlaygroundAssessmentRow } from "@/lib/playground/assessment-index-pure";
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
        <SearchAsYouTypeInput initialValue={query} placeholder="Buscar criança pelo nome..." className="input pl-9 text-sm" />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border p-6 text-sm text-ink-faint" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
          {totalCount === 0
            ? "Nenhuma avaliação liberada ainda."
            : "Nenhuma criança encontrada com esse nome. Limpe a busca para ver todas."}
        </p>
      ) : (
        <div
          className="overflow-hidden rounded-xl border shadow-sm"
          style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}
        >
          <div
            className="hidden border-b px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint lg:grid lg:grid-cols-[minmax(180px,1.2fr)_minmax(180px,1fr)_170px_auto] lg:gap-4"
            style={{ borderColor: "var(--color-neutral-200)", background: "var(--color-paper-surface, #fafaf8)" }}
            aria-hidden
          >
            <span>Criança</span>
            <span>Local e protocolos</span>
            <span>Visitas</span>
            <span className="text-right">Status</span>
          </div>
          <ul className="m-0 flex list-none flex-col divide-y p-0">
            {rows.map((r) => (
              <li key={r.seriesId} className="flex flex-wrap items-center">
                <Link
                  href={hrefPrefix ? `${hrefPrefix}/${r.patientId}` : `/terapeuta/paciente/${r.patientId}/playground`}
                  className="flex min-h-[56px] min-w-0 flex-1 basis-64 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 no-underline hover:bg-neutral-50 lg:grid lg:min-h-[48px] lg:grid-cols-[minmax(180px,1.2fr)_minmax(180px,1fr)_170px_auto] lg:items-center lg:gap-4 lg:py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{r.patientName}</div>
                    <div className="text-xs text-ink-faint lg:hidden">
                      {r.locationName ? `${r.locationName} · ` : ""}
                      {r.protocols.length > 0 ? `${r.protocols.join(", ")} · ` : ""}
                      {r.visitsDone} {r.visitsDone === 1 ? "visita" : "visitas"}
                      {r.lastVisitAt ? ` · última ${day(r.lastVisitAt)}` : ""}
                      {r.evaluators.length > 0 ? ` · ${r.evaluators.join(", ")}` : ""}
                    </div>
                    {r.evaluators.length > 0 && (
                      <div className="hidden truncate text-xs text-ink-faint lg:block">{r.evaluators.join(", ")}</div>
                    )}
                  </div>
                  <div className="hidden min-w-0 truncate text-xs text-ink-soft lg:block">
                    {[r.locationName, r.protocols.join(", ")].filter(Boolean).join(" · ") || "—"}
                  </div>
                  <div className="hidden text-xs text-ink-soft lg:block">
                    {r.visitsDone} {r.visitsDone === 1 ? "visita" : "visitas"}
                    {r.lastVisitAt ? ` · ${day(r.lastVisitAt)}` : ""}
                  </div>
                  <span className={`tag-status lg:justify-self-end ${r.status === "concluida" ? "st-realizada" : "st-agendada"}`}>{r.statusLabel}</span>
                </Link>
                {canEmit && r.visitsDone > 0 && (
                  <div className="px-4 pb-3 sm:py-3 sm:pl-0">
                    <EmitReportButton seriesId={r.seriesId} patientName={r.patientName} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
