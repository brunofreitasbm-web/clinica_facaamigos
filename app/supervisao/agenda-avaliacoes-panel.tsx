"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { searchAnamneseAppointmentsAction, type AnamneseSearchHit } from "./evaluation-calendar-actions";
import { EvaluationCalendar } from "./evaluation-calendar";
import { PatientFeedbackButton } from "./patient-feedback-modal";
import type { EvaluationPoolItem } from "@/lib/evaluation-agenda";
import type { PendingConfirmationItem } from "./evaluation-calendar-actions";

const SUB_TABS = [
  { key: "calendario", label: "Calendário" },
  { key: "acolhimentos", label: "Planilha de Pacientes" },
] as const;
type SubTabKey = (typeof SUB_TABS)[number]["key"];

const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: CLINIC_TIMEZONE });
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE, weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Busca única: nome da criança, responsável, telefone ou CPF → data do agendamento; clicar abre a semana. */
function AnamneseSearch({ onPick }: { onPick: (date: string) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<AnamneseSearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits(null);
      setError(null);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await searchAnamneseAppointmentsAction(q);
      if (cancelled) return;
      setLoading(false);
      if (res.success) {
        setHits(res.hits);
        setError(null);
      } else setError(res.error);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="relative w-full max-w-sm">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar criança, responsável, telefone ou CPF"
        aria-label="Buscar agendamento de anamnese ou devolutiva na agenda"
        className="input w-full text-sm"
      />
      {q.trim().length >= 2 ? (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-paper-line-strong bg-white p-1 shadow-lg">
          {error ? <p className="p-3 text-sm text-status-negative">{error}</p> : null}
          {!error && loading && !hits ? <p className="p-3 text-sm text-ink-soft">Buscando…</p> : null}
          {!error && hits?.length === 0 ? <p className="p-3 text-sm text-ink-soft">Nenhum agendamento encontrado para “{q.trim()}”.</p> : null}
          {hits?.map((h) => (
            <button /* ui-exempt: item de lista selecionável */
              key={h.id}
              type="button"
              onClick={() => {
                onPick(dayKey(h.startsAt));
                setQ("");
              }}
              className="flex w-full flex-col rounded-md px-3 py-2 text-left hover:bg-paper"
            >
              <span className="text-sm font-semibold text-ink">{h.patientName}</span>
              <span className="text-xs text-ink-soft">
                {dayLabel(h.startsAt)} · {h.therapistName}
                {h.guardianName ? ` · Resp.: ${h.guardianName}` : ""}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SubTabBadge({ value, urgent }: { value: number; urgent?: boolean }) {
  if (!value) return null;
  return (
    <span
      className={`ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${urgent ? "animate-pulse bg-status-negative text-white" : "bg-paper text-ink"}`}
    >
      {value}
    </span>
  );
}

/**
 * Aba "Agenda" do painel de coordenação — calendário semanal
 * único de 1ª avaliação/anamnese/acolhimento, independente de onde o
 * paciente veio (WhatsApp/anamnese, PDF de convênio, presencial pela
 * Recepção). A aprovação de documentos continua em telas próprias — esta
 * aba só concentra o agendamento em si.
 */
export function AgendaAvaliacoesPanel({
  pool,
  pendingConfirmations,
  therapists,
  rooms,
  acolhimentosPanel,
  acolhimentosCount = 0,
  acolhimentosUrgent = false,
}: {
  pool: EvaluationPoolItem[];
  pendingConfirmations: PendingConfirmationItem[];
  therapists: { id: string; name: string }[];
  rooms: { id: string; name: string; isEvaluationRoom?: boolean }[];
  acolhimentosPanel: ReactNode;
  acolhimentosCount?: number;
  acolhimentosUrgent?: boolean;
}) {
  const [subTab, setSubTab] = useState<SubTabKey>("calendario");
  const [focusDate, setFocusDate] = useState<string | null>(null);
  const readyCount = pool.filter((p) => p.ready).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-ink">Agenda</h2>
        <AnamneseSearch
          onPick={(date) => {
            setSubTab("calendario");
            setFocusDate(date);
          }}
        />
        <div className="flex items-center gap-3">
          <PatientFeedbackButton />
          <nav className="flex gap-1 rounded-lg border border-paper-line-strong bg-white p-1">
            {SUB_TABS.map((t) => (
              <button /* ui-exempt: item de lista selecionável */
                key={t.key}
                type="button"
                onClick={() => setSubTab(t.key)}
                className="flex items-center rounded-md px-3 py-1.5 text-xs font-semibold"
                style={{
                  background: subTab === t.key ? "var(--color-accent)" : "transparent",
                  color: subTab === t.key ? "var(--color-bg)" : "var(--color-ink-soft, inherit)",
                }}
              >
                {t.label}
                {t.key === "calendario" ? <SubTabBadge value={readyCount} /> : null}
                {t.key === "acolhimentos" ? <SubTabBadge value={acolhimentosCount} urgent={acolhimentosUrgent} /> : null}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {subTab === "acolhimentos" ? acolhimentosPanel : null}
      {subTab === "calendario" ? <EvaluationCalendar pool={pool} pendingConfirmations={pendingConfirmations} therapists={therapists} rooms={rooms} focusDate={focusDate} /> : null}
    </div>
  );
}
