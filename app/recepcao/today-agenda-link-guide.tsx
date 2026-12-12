import { useState } from "react";
import { linkAuthorizationToAppointment, getPatientActiveAuthorizations, type PatientAuthorizationOption } from "./agenda/session-actions";
import type { RunAction } from "./use-session-row-actions";
import type { TodaySession } from "./today-agenda-types";

export function TodayAgendaLinkGuide({
  session,
  isPending,
  runAction,
}: {
  session: Pick<TodaySession, "id" | "patientId" | "authorizationId" | "isEvaluation" | "isProvisional" | "status">;
  isPending: boolean;
  runAction: RunAction;
}) {
  const [showLinkGuide, setShowLinkGuide] = useState(false);
  const [guideOptions, setGuideOptions] = useState<PatientAuthorizationOption[] | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState("");

  const canLinkGuide = !session.authorizationId && !session.isEvaluation && (!session.isProvisional || session.status === "realizada");
  if (!canLinkGuide) return null;

  function openLinkGuide() {
    setShowLinkGuide(true);
    if (!guideOptions) {
      getPatientActiveAuthorizations(session.patientId).then(setGuideOptions);
    }
  }

  if (!showLinkGuide) {
    return (
      <button type="button" onClick={openLinkGuide} className="mt-1 text-[11px] text-chart underline">
        Vincular guia
      </button>
    );
  }

  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {guideOptions === null ? (
        <p className="text-[11px] text-ink-faint">Carregando guias…</p>
      ) : guideOptions.length === 0 ? (
        <p className="text-[11px] text-ink-faint">Paciente sem guia ativa.</p>
      ) : (
        <select value={selectedGuideId} onChange={(e) => setSelectedGuideId(e.target.value)} className="input text-xs">
          <option value="">Selecione a guia</option>
          {guideOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.procedureCode} · {g.guideNumber ?? "s/ nº"} · {g.sessionsUsed}/{g.sessionsAuthorized}
            </option>
          ))}
        </select>
      )}
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={isPending || !selectedGuideId}
          onClick={() =>
            runAction(async () => {
              const result = await linkAuthorizationToAppointment(session.id, selectedGuideId);
              if (result.success) {
                setShowLinkGuide(false);
                setSelectedGuideId("");
              }
              return result;
            })
          }
          className="btn btn-primary text-xs"
        >
          Confirmar
        </button>
        <button
          type="button"
          onClick={() => {
            setShowLinkGuide(false);
            setSelectedGuideId("");
          }}
          className="btn btn-secondary text-xs"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
