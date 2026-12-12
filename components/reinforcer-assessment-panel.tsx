"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  REINFORCER_REACTIONS,
  buildReinforcerHierarchies,
  classifyReinforcerMagnitude,
  computeReinforcerTotal,
  type ReinforcerAssessmentRecord,
  type ReinforcerItemEntry,
  type ReinforcerReactionKey,
} from "@/lib/reinforcer-assessments";
import { saveReinforcerAssessment } from "@/lib/reinforcer-assessment-actions";

type DraftRow = {
  id: string;
  name: string;
  reactions: ReinforcerReactionKey[];
};

function makeEmptyRows(count = 7): DraftRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `row-${idx + 1}`,
    name: "",
    reactions: [],
  }));
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR");
}

function magnitudeBadgeClass(total: number): string {
  if (total < 0) return "border-status-negative-border bg-status-negative-bg text-status-negative-text";
  if (total === 0) return "border-paper-line-strong bg-paper-subtle text-ink-faint";
  if (total <= 2) return "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200";
  if (total <= 4) return "border-accent-2-300 bg-accent-2-100 text-accent-2-700";
  return "border-status-positive-border bg-status-positive-bg text-status-positive-text";
}

export function ReinforcerAssessmentPanel({
  patientId,
  clinicId,
  history,
}: {
  patientId: string;
  clinicId: string;
  history: ReinforcerAssessmentRecord[];
}) {
  const router = useRouter();
  const latest = history[0] ?? null;

  const [rows, setRows] = useState<DraftRow[]>(() =>
    latest && latest.items.length > 0
      ? latest.items.map((item) => ({ id: item.id, name: item.name, reactions: [...item.reactions] }))
      : makeEmptyRows(7),
  );
  const [notes, setNotes] = useState(latest?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const evaluatedItems: ReinforcerItemEntry[] = useMemo(
    () =>
      rows.map((r) => {
        const total = computeReinforcerTotal(r.reactions);
        return {
          id: r.id,
          name: r.name,
          reactions: r.reactions,
          total,
          magnitude: classifyReinforcerMagnitude(total),
        };
      }),
    [rows],
  );

  const { reinforcers, aversives } = useMemo(
    () => buildReinforcerHierarchies(evaluatedItems),
    [evaluatedItems],
  );

  function toggleReaction(rowId: string, key: ReinforcerReactionKey) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const exists = row.reactions.includes(key);
        const nextReactions = exists
          ? row.reactions.filter((r) => r !== key)
          : [...row.reactions, key];
        return { ...row, reactions: nextReactions };
      }),
    );
  }

  function updateName(rowId: string, name: string) {
    setRows((prev) => prev.map((row) => (row.id === rowId ? { ...row, name } : row)));
  }

  function addRow() {
    setRows((prev) => [...prev, { id: `row-${Date.now()}-${prev.length + 1}`, name: "", reactions: [] }]);
  }

  function removeRow(rowId: string) {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  }

  function handleSave() {
    setError(null);
    setSuccess(false);
    const payload = evaluatedItems.filter((i) => i.name.trim().length > 0);
    if (payload.length === 0) {
      setError("Preencha o nome de pelo menos um item oferecido antes de salvar.");
      return;
    }

    const formData = new FormData();
    formData.set("items", JSON.stringify(payload));
    formData.set("notes", notes);

    startTransition(async () => {
      const result = await saveReinforcerAssessment(patientId, clinicId, formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSuccess(true);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-xl border border-paper-line-strong bg-paper/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0 text-base font-bold">
              Checklist de Reforçadores
            </h6>
            <p className="mt-1 text-xs text-ink-soft">
              Apresente os itens (sugestão: 7 itens, randomizando a posição) e clique nas reações observadas. A pontuação e as hierarquias são calculadas automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={addRow}
            className="btn btn-secondary min-h-[40px] text-xs font-semibold"
          >
            + Adicionar item
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-paper-line-strong bg-paper-subtle/70 text-left">
                <th className="p-2.5 font-semibold text-ink w-[190px]">Item oferecido</th>
                {REINFORCER_REACTIONS.map((r) => (
                  <th key={r.key} className="p-2 text-center font-semibold text-ink-soft">
                    <div>{r.shortLabel}</div>
                    <div className="text-[10px] font-bold text-ink-faint">
                      {r.points > 0 ? `+${r.points} pt${r.points > 1 ? "s" : ""}` : `${r.points} pt`}
                    </div>
                  </th>
                ))}
                <th className="p-2.5 text-center font-semibold text-ink w-[110px]">Total</th>
                <th className="p-2 w-[36px]" aria-label="Remover" />
              </tr>
            </thead>
            <tbody className="divide-y divide-paper-line">
              {evaluatedItems.map((item, index) => (
                <tr key={item.id} className="hover:bg-paper-subtle/40">
                  <td className="p-2">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => updateName(item.id, e.target.value)}
                      placeholder={`Ex.: Item ${index + 1}`}
                      aria-label={`Nome do item ${index + 1}`}
                      className="w-full rounded-md border border-paper-line-strong bg-paper px-2.5 py-2 text-xs text-ink"
                    />
                  </td>
                  {REINFORCER_REACTIONS.map((r) => {
                    const checked = item.reactions.includes(r.key);
                    return (
                      <td key={r.key} className="p-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => toggleReaction(item.id, r.key)}
                          aria-pressed={checked}
                          title={`${r.label} (${r.points > 0 ? `+${r.points}` : r.points} pt)`}
                          className={`mx-auto flex h-10 w-10 items-center justify-center rounded-lg border text-xs font-bold transition-all active:scale-95 ${
                            checked
                              ? r.points < 0
                                ? "border-status-negative-border bg-status-negative-bg text-status-negative-text"
                                : "border-accent bg-accent text-white"
                              : "border-paper-line-strong bg-paper text-ink-faint hover:border-ink-soft"
                          }`}
                        >
                          {checked ? (r.points > 0 ? `+${r.points}` : r.points) : "·"}
                        </button>
                      </td>
                    );
                  })}
                  <td className="p-2 text-center">
                    <div className="font-bold text-sm text-ink tabular-figure">{item.total}</div>
                    {item.name.trim() && (
                      <span
                        className={`mt-0.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${magnitudeBadgeClass(item.total)}`}
                      >
                        {item.magnitude}
                      </span>
                    )}
                  </td>
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => removeRow(item.id)}
                      disabled={rows.length <= 1}
                      aria-label={`Remover item ${index + 1}`}
                      className="rounded p-1.5 text-ink-faint hover:text-status-negative-text disabled:opacity-30"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-status-positive-border/60 bg-paper/60 p-4">
          <h6 className="m-0 text-sm font-bold text-status-positive-text">
            Hierarquia de reforçadores ({reinforcers.length})
          </h6>
          <p className="mt-1 text-[11px] text-ink-faint">
            Ordenados da maior para a menor magnitude conforme pontuação positiva.
          </p>
          {reinforcers.length === 0 ? (
            <p className="mt-3 text-xs text-ink-faint">Nenhum reforçador positivo pontuado ainda.</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-1.5 pl-4 text-xs text-ink">
              {reinforcers.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 border-b border-paper-line pb-1 last:border-0">
                  <span className="font-medium">{item.name}</span>
                  <span className="whitespace-nowrap font-bold text-status-positive-text tabular-figure">
                    +{item.total} pts · {item.magnitude}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="rounded-xl border border-status-negative-border/60 bg-paper/60 p-4">
          <h6 className="m-0 text-sm font-bold text-status-negative-text">
            Hierarquia de itens aversivos ({aversives.length})
          </h6>
          <p className="mt-1 text-[11px] text-ink-faint">
            Itens com pontuação negativa — evitar o uso como reforçadores nos treinos.
          </p>
          {aversives.length === 0 ? (
            <p className="mt-3 text-xs text-ink-faint">Nenhum item aversivo identificado.</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-1.5 pl-4 text-xs text-ink">
              {aversives.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 border-b border-paper-line pb-1 last:border-0">
                  <span className="font-medium">{item.name}</span>
                  <span className="whitespace-nowrap font-bold text-status-negative-text tabular-figure">
                    {item.total} pt
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="rounded-xl border border-paper-line-strong bg-paper/60 p-4">
        <label className="text-xs font-semibold text-ink">
          Observações da avaliação de preferências (opcional)
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Ex.: Saciedade rápida com massinha; preferência por cores vibrantes e sons musicais..."
            className="mt-1.5 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-xs text-ink"
          />
        </label>
      </div>

      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-paper-line-strong bg-paper/95 p-3.5 shadow-lg backdrop-blur-md sm:p-4">
        <div className="flex flex-col">
          <span className="text-xs font-bold text-ink">
            {reinforcers.length} reforçador(es) · {aversives.length} aversivo(s)
          </span>
          <span className="text-[11px] text-ink-faint">
            {success
              ? "Avaliação de reforçadores salva com sucesso!"
              : error
              ? error
              : "Recomenda-se reavaliar preferências periodicamente."}
          </span>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={isPending}
          className="btn btn-primary min-h-[48px] px-6 text-sm font-semibold"
        >
          {isPending ? "Salvando…" : "Salvar avaliação de reforçadores"}
        </button>
      </div>

      {history.length > 0 && (
        <div className="rounded-xl border border-paper-line-strong bg-paper/60 p-4">
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3 text-sm font-semibold">
            Histórico de avaliações de reforçadores
          </h6>
          <ul className="m-0 flex flex-col gap-2 pl-0 text-xs text-ink-soft" style={{ listStyle: "none" }}>
            {history.map((h) => {
              const { reinforcers: top, aversives: av } = buildReinforcerHierarchies(h.items);
              return (
                <li key={h.id} className="border-b border-paper-line pb-2 last:border-0 last:pb-0">
                  <div className="font-semibold text-ink">
                    {formatDate(h.assessedAt)} · {h.assessedByName}
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-faint">
                    Top reforçadores:{" "}
                    {top.length > 0
                      ? top
                          .slice(0, 4)
                          .map((i) => `${i.name} (+${i.total})`)
                          .join(", ")
                      : "nenhum"}
                    {av.length > 0 ? ` · Aversivos: ${av.map((i) => i.name).join(", ")}` : ""}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
