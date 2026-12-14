"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { FAMILY_GUIDANCE_LABEL } from "@/lib/session-note-fields";
import { toggleGuidanceCheckin } from "./actions";

export type GuidanceItem = {
  appointmentId: string;
  startsAt: string;
  orientacoes: string[];
};

export type GuidanceCheckinRow = {
  appointmentId: string;
  guidanceKey: string;
  note: string | null;
};

function makeKey(appointmentId: string, guidanceKey: string) {
  return `${appointmentId}::${guidanceKey}`;
}

export function HomeActivitiesCard({
  patientId,
  guardianId,
  items,
  initialCheckins,
}: {
  patientId: string;
  guardianId: string | null;
  items: GuidanceItem[];
  initialCheckins: GuidanceCheckinRow[];
}) {
  const [checkedMap, setCheckedMap] = useState<Record<string, { checked: boolean; note: string }>>(() => {
    const map: Record<string, { checked: boolean; note: string }> = {};
    for (const c of initialCheckins) {
      map[makeKey(c.appointmentId, c.guidanceKey)] = { checked: true, note: c.note ?? "" };
    }
    return map;
  });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) return null;

  function handleToggle(appointmentId: string, guidanceKey: string, noteOverride?: string) {
    if (!guardianId) return;
    setError(null);
    const k = makeKey(appointmentId, guidanceKey);
    const prev = checkedMap[k] ?? { checked: false, note: "" };
    const nextChecked = noteOverride !== undefined ? true : !prev.checked;
    const nextNote = noteOverride !== undefined ? noteOverride : prev.note;

    setCheckedMap((m) => ({ ...m, [k]: { checked: nextChecked, note: nextNote } }));

    startTransition(async () => {
      const res = await toggleGuidanceCheckin(
        patientId,
        guardianId,
        appointmentId,
        guidanceKey,
        nextChecked,
        nextNote.trim() || undefined,
      );
      if (!res.success) {
        setCheckedMap((m) => ({ ...m, [k]: prev }));
        setError(res.error);
      } else {
        setEditingKey(null);
      }
    });
  }

  return (
    <section id="atividades">
      <div className="flex items-center justify-between gap-2">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          Orientações e atividades para casa
        </h6>
        <span className="text-xs text-ink-soft">Toque para marcar o que já fizeram</span>
      </div>

      {error && (
        <p role="alert" className="mt-1 text-xs" style={{ color: "var(--status-falta)" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
        {items.map((g) => {
          const validTags = (g.orientacoes ?? []).filter((o) => o !== "nenhuma");
          if (validTags.length === 0) return null;
          return (
            <div key={g.appointmentId} className="card flex flex-col gap-2">
              <div style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>
                Sessão de {new Date(g.startsAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
              </div>
              <div className="flex flex-col gap-2">
                {validTags.map((tag) => {
                  const k = makeKey(g.appointmentId, tag);
                  const state = checkedMap[k] ?? { checked: false, note: "" };
                  const label = FAMILY_GUIDANCE_LABEL[tag] ?? tag;
                  const isEditing = editingKey === k;

                  return (
                    <div key={tag} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!guardianId || isPending}
                          aria-pressed={state.checked}
                          onClick={() => handleToggle(g.appointmentId, tag)}
                          className={`btn btn-sm inline-flex items-center gap-2 text-left text-xs ${
                            state.checked ? "btn-primary" : "btn-secondary"
                          }`}
                        >
                          <span
                            aria-hidden
                            className="flex h-5 w-5 items-center justify-center rounded-full border"
                            style={{
                              borderColor: state.checked ? "var(--status-realizada)" : "var(--color-divider)",
                              background: state.checked ? "var(--status-realizada)" : "transparent",
                              color: "#fff",
                            }}
                          >
                            {state.checked && <Check size={12} />}
                          </span>
                          <span>{label}</span>
                          {state.checked && (
                            <span className="text-[11px] font-medium" style={{ color: "var(--color-teal-700)" }}>
                              · Fizemos em casa
                            </span>
                          )}
                        </button>

                        {state.checked && !isEditing && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm text-xs"
                            onClick={() => {
                              setEditingKey(k);
                              setDraftNote(state.note);
                            }}
                          >
                            {state.note ? "Editar nota" : "Contar como foi"}
                          </button>
                        )}
                      </div>

                      {state.checked && state.note && !isEditing && (
                        <p className="m-0 pl-2 text-xs text-ink-soft">&ldquo;{state.note}&rdquo;</p>
                      )}

                      {isEditing && (
                        <div className="flex flex-col gap-2 pl-2">
                          <input
                            type="text"
                            maxLength={240}
                            value={draftNote}
                            onChange={(e) => setDraftNote(e.target.value)}
                            placeholder="Como foi em casa? (opcional)"
                            className="input text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm text-xs"
                              disabled={isPending}
                              onClick={() => handleToggle(g.appointmentId, tag, draftNote)}
                            >
                              Salvar nota
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm text-xs"
                              onClick={() => setEditingKey(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
