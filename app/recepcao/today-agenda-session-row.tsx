import { useState } from "react";
import { FileText, Plus, ShieldAlert, UserCheck, Printer } from "lucide-react";
import { ChegadaAvaliacaoModal } from "./chegada-avaliacao-modal";
import { undoAutoFalta } from "./agenda/session-actions";
import { FaltaQuickPanel } from "./falta-quick-panel";
import { PatientFormattedDisplay, PatientStatusBadge } from "@/components/patient-formatted-display";
import type { GuiaModalPatient, TodaySession } from "./today-agenda-types";
import { durationLabel, formatTime, statusDisplay, uiStateOf } from "./today-agenda-format";
import { TodayAgendaLinkGuide } from "./today-agenda-link-guide";
import { useSessionRowActions } from "./use-session-row-actions";

function SessionGuideBadge({ session, onOpenGuia }: { session: TodaySession; onOpenGuia: () => void }) {
  if (session.authorizationId) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
        <FileText className="h-3 w-3" /> Guia Vinculada
      </span>
    );
  }
  if (session.isProvisional && !session.isEvaluation) {
    return (
      <button
        type="button"
        onClick={onOpenGuia}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800 transition-colors"
      >
        <ShieldAlert className="h-3 w-3 text-amber-500" /> Provisória (+ Guia)
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpenGuia}
      className="inline-flex items-center gap-1 text-[11px] font-medium text-chart hover:underline bg-paper-line-strong/40 px-2 py-0.5 rounded"
    >
      <Plus className="h-3 w-3" /> + Guia
    </button>
  );
}

export function SessionRow({
  session,
  setModalPatient,
  setShowGuiaModal,
}: {
  session: TodaySession;
  setModalPatient: (p: GuiaModalPatient) => void;
  setShowGuiaModal: (v: boolean) => void;
}) {
  const { error, warning, isPending, isCheckingIn, runAction, handleCheckIn, handleChegadaConfirmed, handleReprintCoupon, submitFalta } =
    useSessionRowActions(session);
  const [showFaltaForm, setShowFaltaForm] = useState(false);
  const [showChegadaModal, setShowChegadaModal] = useState(false);

  const uiState = uiStateOf(session);
  const display = statusDisplay(session);

  const canCheckin = (session.status === "agendada" || session.status === "confirmada") && !session.checkinAt;
  const canUndoAutoFalta = session.status === "falta_familia" && session.autoMarked && !session.checkoutAt;

  const isCheckedIn = Boolean(session.checkinAt);
  // Ainda dá para registrar chegada ou falta: sessão viva e paciente não chegou.
  const isActive = canCheckin;

  const openGuia = () => {
    setModalPatient({ id: session.patientId, name: session.patientName, appointmentId: session.id });
    setShowGuiaModal(true);
  };

  return (
    <div
      className="grid items-center gap-3 rounded-md border border-paper-line-strong bg-paper/60 px-4 py-3"
      style={{ gridTemplateColumns: "72px 1fr 130px auto" }}
    >
      <div className="text-xs">
        <p className="font-mono font-medium text-ink">{formatTime(session.startsAt)}</p>
        <p className="text-ink-faint">{durationLabel(session.startsAt, session.endsAt)}</p>
      </div>

      <div className="min-w-0">
        <PatientFormattedDisplay
          name={session.patientName}
          patientId={session.patientId}
          healthPlanName={session.insurerName}
          healthPlanColor={session.badgeColor}
          isEvaluation={session.isEvaluation}
          size="md"
          subtitle={
            <div className="truncate text-xs text-ink-soft">
              <span>{session.discipline}</span> · <span>{session.therapistName}</span> ·{" "}
              <span className="text-ink-faint">{session.roomName}</span>
            </div>
          }
        />
      </div>

      <div className="text-xs flex flex-col items-start gap-1">
        <PatientStatusBadge
          status={uiState !== "aguardando" ? uiState : session.status}
          customLabel={display.label}
          size="md"
        />

        <SessionGuideBadge session={session} onOpenGuia={openGuia} />

        {canUndoAutoFalta && (
          <button
            type="button"
            disabled={isPending}
            onClick={() => runAction(() => undoAutoFalta(session.id))}
            className="mt-1 block text-[11px] font-medium text-ink-soft underline decoration-dotted hover:text-ink disabled:opacity-50"
          >
            Falta automática · desfazer
          </button>
        )}

        {showFaltaForm && (
          <FaltaQuickPanel
            disabled={isPending}
            onClose={() => setShowFaltaForm(false)}
            onSubmit={(formData) => submitFalta(formData, () => setShowFaltaForm(false))}
          />
        )}
        {error && <p className="mt-1 text-[11px] text-status-negative-text">{error}</p>}
        {warning && (
          <p className="mt-1 text-[11px]" style={{ color: "var(--status-agendada)" }}>
            ⚠ {warning}
          </p>
        )}

        <TodayAgendaLinkGuide session={session} isPending={isPending} runAction={runAction} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {/* Um botão só: "Chegou". Depois dele o selo de status ao lado segue
            sozinho — Na recepção → Em atendimento → Realizada (check-out do
            terapeuta) — sem nada para a recepção clicar. Falta/cancelamento é um
            link discreto, só enquanto o paciente não chegou. */}
        {isActive && (
          <>
            <button
              type="button"
              disabled={isPending}
              onClick={session.isEvaluation ? () => setShowChegadaModal(true) : handleCheckIn}
              className="btn btn-primary inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-5 py-1.5 text-xs font-semibold"
              title={
                session.isEvaluation
                  ? "Registrar chegada (guia e laudo opcionais) e imprimir cupom"
                  : "Registrar a chegada do paciente na recepção"
              }
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>{isCheckingIn ? "Registrando..." : "Chegou"}</span>
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setShowFaltaForm((v) => !v)}
              className="text-[11px] font-medium text-ink-soft underline decoration-dotted hover:text-rose-700 disabled:opacity-50"
              title="Registrar que o paciente faltou ou cancelou"
            >
              Faltou / cancelou
            </button>
          </>
        )}

        {isCheckedIn && (
          <button
            type="button"
            disabled={isPending}
            onClick={handleReprintCoupon}
            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            title="Reimprimir cupom de check-in"
            aria-label="Reimprimir cupom de check-in"
          >
            <Printer className="h-4 w-4" />
          </button>
        )}

        {session.isEvaluation && showChegadaModal && (
          <ChegadaAvaliacaoModal
            isOpen={showChegadaModal}
            onClose={() => setShowChegadaModal(false)}
            appointmentId={session.id}
            patientId={session.patientId}
            patientName={session.patientName}
            onConfirmed={handleChegadaConfirmed}
          />
        )}
      </div>
    </div>
  );
}
