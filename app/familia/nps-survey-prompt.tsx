"use client";

import { useState, useTransition } from "react";
import { submitNpsResponse } from "./actions";
import { CLINIC_NAME } from "@/lib/clinic-identity";

/**
 * NPS Externo (evento/mensal) respondido no portal — nunca mais via
 * WhatsApp (ver 20260908030000_nps_externo_portal_only.sql). A escala muda
 * conforme trigger_type: disparos por evento (evaluation/devolutiva) usam
 * 1-5, o disparo mensal usa 0-10 (mesma regra que antes vivia no webhook do
 * Twilio, agora em submit_nps_response).
 */
export function NpsSurveyPrompt({ surveyId, triggerType }: { surveyId: string; triggerType: string }) {
  const isMensal = triggerType === "mensal";
  const scale = Array.from({ length: isMensal ? 11 : 5 }, (_, i) => (isMensal ? i : i + 1));

  const [score, setScore] = useState<number | null>(null);
  const [scoreEquipe, setScoreEquipe] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (done) {
    return (
      <section className="card">
        <p className="text-sm text-ink">Obrigado por responder! Sua opinião ajuda a clínica a melhorar.</p>
      </section>
    );
  }

  return (
    <section className="card flex flex-col gap-4">
      <div>
        <h6 style={{ color: "var(--color-accent-2-600)" }}>Pesquisa de satisfação</h6>
        <p className="text-sm text-ink-soft">
          {isMensal
            ? `Numa escala de 0 a 10, o quanto você recomendaria a ${CLINIC_NAME} para outra família?`
            : "Esta pesquisa vai direto para a direção. Dê uma nota de 1 (Insatisfeito) a 5 (Excelente) para o espaço e outra para a equipe."}
        </p>
      </div>

      <ScaleRow
        label={isMensal ? null : "Como você avalia o espaço da clínica?"}
        scale={scale}
        value={score}
        onChange={setScore}
      />
      {!isMensal && <ScaleRow label="Como você avalia a equipe?" scale={scale} value={scoreEquipe} onChange={setScoreEquipe} />}

      <div className="field">
        <label>Quer contar mais alguma coisa? (opcional)</label>
        <textarea
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          rows={3}
          className="input"
          placeholder="Escreva aqui, se quiser."
        />
      </div>

      {error && <p style={{ fontSize: 12, color: "var(--status-falta)" }}>{error}</p>}

      <button
        type="button"
        className="btn btn-gold self-start"
        disabled={isPending || score === null || (!isMensal && scoreEquipe === null)}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await submitNpsResponse(surveyId, score as number, feedback, isMensal ? undefined : (scoreEquipe as number));
            if (!result.success) {
              setError(result.error);
              return;
            }
            setDone(true);
          });
        }}
      >
        {isPending ? "Enviando…" : "Enviar resposta"}
      </button>
    </section>
  );
}

function ScaleRow({
  label,
  scale,
  value,
  onChange,
}: {
  label: string | null;
  scale: number[];
  value: number | null;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <p className="m-0 text-sm font-semibold text-ink">{label}</p>}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label ?? "Nota"}>
        {scale.map((n) => (
          <button /* ui-exempt: nota da escala NPS (segmento de 32px), não é botão de ação */
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className="flex items-center justify-center text-sm font-semibold"
            style={{
              width: 32,
              height: 32,
              borderRadius: 6,
              border: `1px solid ${value === n ? "var(--color-accent)" : "var(--color-divider)"}`,
              background: value === n ? "var(--color-accent)" : "transparent",
              color: value === n ? "#fff" : "var(--color-text)",
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
