"use client";

import { useState, useTransition } from "react";
import { voteFamilyPoll } from "./actions";

/**
 * Enquete de um toque dentro do post do mural. A escolha aparece na hora (atualização
 * otimista) e volta atrás, com aviso, se o servidor recusar. Enquanto aberta, o
 * responsável pode trocar o voto; depois do encerramento só vê a própria escolha.
 */
export function FamilyPoll({
  broadcastId,
  options,
  initialChoice,
  closed,
}: {
  broadcastId: string;
  options: string[];
  initialChoice: number | null;
  closed: boolean;
}) {
  const [choice, setChoice] = useState<number | null>(initialChoice);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function vote(index: number) {
    if (closed || index === choice) return;
    const previous = choice;
    setChoice(index);
    setError(null);
    startTransition(async () => {
      const r = await voteFamilyPoll(broadcastId, index);
      if (!r.success) {
        setChoice(previous);
        setError(r.error);
      }
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
      {options.map((label, i) => (
        <button
          key={label}
          type="button"
          className={`btn ${choice === i ? "btn-primary" : "btn-secondary"}`}
          disabled={isPending || closed}
          aria-pressed={choice === i}
          onClick={() => vote(i)}
        >
          {label}
        </button>
      ))}
      {error && (
        <p role="alert" style={{ fontSize: 13, margin: 0 }}>
          {error}
        </p>
      )}
      {!error && choice !== null && (
        <p role="status" style={{ fontSize: 13, margin: 0 }}>
          {closed ? "Enquete encerrada. Obrigado por participar!" : "Obrigado por participar! Você pode trocar a sua resposta quando quiser."}
        </p>
      )}
      {!error && choice === null && closed && (
        <p style={{ fontSize: 13, margin: 0 }}>Esta enquete já foi encerrada.</p>
      )}
    </div>
  );
}
