"use client";

import { useState, useTransition } from "react";
import { recordABCEvent, type ABCLog } from "@/lib/aba-actions";
import { useBackLayers } from "@/lib/use-back-handler";

interface ABCLoggerProps {
  appointmentId: string;
  initialLogs?: ABCLog[];
}

export function ABCLogger({ appointmentId, initialLogs = [] }: ABCLoggerProps) {
  const [logs, setLogs] = useState<ABCLog[]>(initialLogs);
  const [antecedent, setAntecedent] = useState("");
  const [behavior, setBehavior] = useState("");
  const [consequence, setConsequence] = useState("");
  const [intensity, setIntensity] = useState<"leve" | "moderada" | "grave">("leve");
  const [isOpen, setIsOpen] = useState(false);


  // Botão/gesto voltar do celular fecha o painel em vez de sair da página.
  useBackLayers([{ active: isOpen, back: () => setIsOpen(false) }]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const QUICK_ANTECEDENTS = ["Instrução direta", "Retirada de item preferido", "Transição de atividade", "Ruído/Estímulo sensorial", "Livre brincar"];
  const QUICK_CONSEQUENCES = ["Redirecionamento", "Suporte sensorial", "Pausa estruturada", "Reforço diferencial", "Extinção/Ignorar"];

  function handleSubmit(e?: React.SyntheticEvent) {
    if (e) e.preventDefault();
    if (!antecedent.trim() || !behavior.trim() || !consequence.trim()) {
      setError("Preencha o antecedente, comportamento e a consequência.");
      return;
    }

    setError(null);
    startTransition(async () => {
      const res = await recordABCEvent(appointmentId, antecedent, behavior, consequence, intensity);
      if (res.success && res.abcLog) {
        setLogs((prev) => [...prev, res.abcLog!]);
        setAntecedent("");
        setBehavior("");
        setConsequence("");
        setIntensity("leve");
        setIsOpen(false);
      } else {
        setError(res.error || "Erro ao salvar registro ABC.");
      }
    });
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-lg">📊</span>
          <h3 className="text-base font-bold text-ink">
            Registro Funcional ABC (Antecedente - Comportamento - Consequência)
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-neutral-800 transition"
        >
          <span>{isOpen ? "✕" : "＋"}</span>
          {isOpen ? "Fechar Form" : "Registrar Ocorrência ABC"}
        </button>
      </div>

      {isOpen && (
        <div className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-100 p-3.5">
          <p className="text-xs font-semibold text-ink-soft">
            Nova Ocorrência Comportamental na Sessão
          </p>

          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1">
              Antecedente (A) — O que aconteceu logo antes?
            </label>
            <input
              type="text"
              value={antecedent}
              onChange={(e) => setAntecedent(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ex: Pedido de transição da massinha para a mesa"
              className="w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm"
            />
            <div className="flex flex-wrap gap-1 mt-1">
              {QUICK_ANTECEDENTS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setAntecedent(item)}
                  className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-medium text-ink-soft hover:bg-neutral-300"
                >
                  + {item}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1">
              Comportamento (B) — Descrição objetiva da ação observada
            </label>
            <input
              type="text"
              value={behavior}
              onChange={(e) => setBehavior(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ex: Gritou e jogou objeto no chão por 30 segundos"
              className="w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1">
              Consequência (C) — O que ocorreu imediatamente após?
            </label>
            <input
              type="text"
              value={consequence}
              onChange={(e) => setConsequence(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ex: Oferecido suporte com ajuda tátil e redirecionamento"
              className="w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm"
            />
            <div className="flex flex-wrap gap-1 mt-1">
              {QUICK_CONSEQUENCES.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setConsequence(item)}
                  className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-medium text-ink-soft hover:bg-neutral-300"
                >
                  + {item}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1">
              Intensidade da Ocorrência
            </label>
            <div className="flex gap-2">
              {(["leve", "moderada", "grave"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setIntensity(level)}
                  className={`flex-1 rounded-md py-1.5 text-xs font-bold capitalize transition ${
                    intensity === level
                      ? level === "leve"
                        ? "bg-amber-500 text-white"
                        : level === "moderada"
                        ? "bg-orange-500 text-white"
                        : "bg-rose-600 text-white"
                      : "bg-neutral-100 text-ink-soft hover:bg-neutral-200"
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          {error && <p className="text-xs font-semibold text-status-negative-text">{error}</p>}

          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={isPending}
            className="w-full rounded-lg bg-status-positive-text py-2 text-xs font-bold text-white shadow hover:bg-status-positive-text disabled:opacity-50 transition"
          >
            {isPending ? "Gravando..." : "Salvar Registro ABC"}
          </button>
        </div>
      )}

      {logs.length > 0 ? (
        <div className="space-y-2 pt-2">
          {logs.map((log, index) => (
            <div
              key={log.id || index}
              className="flex flex-col gap-1 rounded-lg border border-neutral-100 bg-neutral-100 p-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">
                  Ocorrência #{index + 1}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-bold uppercase text-[10px] ${
                    log.intensity === "grave"
                      ? "bg-status-negative-soft text-status-negative-text"
                      : log.intensity === "moderada"
                      ? "bg-status-pending-soft text-status-pending-text"
                      : "bg-status-pending-soft text-status-pending-text"
                  }`}
                >
                  {log.intensity || "leve"}
                </span>
              </div>
              <p className="text-ink-soft">
                <strong className="text-ink">A:</strong> {log.antecedent} →{" "}
                <strong className="text-ink">B:</strong> {log.behavior_description} →{" "}
                <strong className="text-ink">C:</strong> {log.consequence}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-ink-faint italic">
          Nenhuma ocorrência funcional ABC registrada nesta sessão.
        </p>
      )}
    </div>
  );
}
