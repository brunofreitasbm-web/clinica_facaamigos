"use client";

import { useState, useTransition } from "react";
import { CalendarCheck } from "lucide-react";
import { sendEvaluationOfferFromPatient } from "./offer-actions";

export function SendOfferButton({ patientId, firstName }: { patientId: string; firstName: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <p role="status" className="m-0 text-sm text-ink-soft">
        Horários enviados ao responsável de {firstName} pelo WhatsApp.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0 text-sm text-ink-soft">Guia ativa, mas a família ainda não recebeu os horários da 1ª avaliação.</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const res = await sendEvaluationOfferFromPatient(patientId);
            if (res.success) setDone(true);
            else setError(res.error);
          });
        }}
        className="btn btn-primary justify-center gap-1.5 self-start text-sm"
      >
        <CalendarCheck size={14} aria-hidden />
        {pending ? "Enviando…" : "Enviar horários da 1ª avaliação"}
      </button>
      {error && (
        <p role="alert" className="m-0 text-xs text-status-negative-text">
          {error}
        </p>
      )}
    </div>
  );
}
