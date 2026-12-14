import { Sparkles } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import {
  FAMILY_ENGAGEMENT_LABEL,
  FAMILY_MOOD_LABEL,
  type FamilyEngagement,
  type FamilyMood,
} from "@/lib/family-session-summary-pure";

export type FamilySessionSummaryItem = {
  id: string;
  dateIso: string;
  discipline: string | null;
  therapistName: string | null;
  mood: FamilyMood;
  engagement: FamilyEngagement;
  highlight: string;
};

/** Cartão acolhedor "Como foi a sessão" exibido no Portal da Família (sem dados clínicos brutos). */
export function SessionSummaryCard({
  summaries,
  firstName,
}: {
  summaries: FamilySessionSummaryItem[];
  firstName: string;
}) {
  if (summaries.length === 0) return null;

  const [latest, ...older] = summaries;

  return (
    <section id="como-foi" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          Como foi a sessão de {firstName}
        </h6>
        <span className="text-xs text-ink-soft">
          {new Date(latest.dateIso).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
        </span>
      </div>

      <article
        className="card flex flex-col gap-2.5"
        style={{ borderLeft: "4px solid var(--color-accent-2)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
            <Sparkles size={14} aria-hidden style={{ color: "var(--color-accent-2-600)" }} />
            <span>
              {latest.discipline ?? "Sessão"}
              {latest.therapistName ? ` · ${latest.therapistName}` : ""}
            </span>
          </div>
        </div>

        <p className="m-0 text-sm font-medium leading-relaxed text-ink">{latest.highlight}</p>

        <div className="flex flex-wrap gap-1.5">
          <span className="tag-status st-realizada text-xs">
            {FAMILY_MOOD_LABEL[latest.mood] ?? latest.mood}
          </span>
          <span className="tag-status st-agendada text-xs">
            {FAMILY_ENGAGEMENT_LABEL[latest.engagement] ?? latest.engagement}
          </span>
        </div>
      </article>

      {older.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-ink-soft">
            Ver sessões anteriores ({older.length})
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {older.map((s) => (
              <article key={s.id} className="card flex flex-col gap-1.5" style={{ padding: "12px 14px" }}>
                <div className="flex items-center justify-between gap-2 text-xs text-ink-soft">
                  <span>
                    {s.discipline ?? "Sessão"}
                    {s.therapistName ? ` · ${s.therapistName}` : ""}
                  </span>
                  <span>{new Date(s.dateIso).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}</span>
                </div>
                <p className="m-0 text-xs text-ink">{s.highlight}</p>
                <div className="flex flex-wrap gap-1.5">
                  <span className="tag-status st-realizada text-[11px]">
                    {FAMILY_MOOD_LABEL[s.mood] ?? s.mood}
                  </span>
                  <span className="tag-status st-agendada text-[11px]">
                    {FAMILY_ENGAGEMENT_LABEL[s.engagement] ?? s.engagement}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
