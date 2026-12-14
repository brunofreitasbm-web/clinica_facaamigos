"use client";

import { useState, useTransition } from "react";
import { Check, HeartHandshake } from "lucide-react";
import {
  FAMILY_ENGAGEMENT_OPTIONS,
  FAMILY_HIGHLIGHT_PRESETS,
  FAMILY_MOOD_OPTIONS,
  MAX_HIGHLIGHT_LENGTH,
  suggestFamilyEngagement,
  type FamilyEngagement,
  type FamilyMood,
} from "@/lib/family-session-summary-pure";
import { upsertFamilySessionSummary } from "../family-summary-actions";

export type FamilySummaryDraftValue = {
  enabled: boolean;
  mood: FamilyMood | null;
  engagement: FamilyEngagement;
  highlight: string;
};

/**
 * Bloco compacto na Etapa 3 da evolução: 2 toques (humor + destaque) para enviar
 * um resumo acolhedor para a família sem expor evolução clínica bruta.
 */
export function FamilySummaryFields({
  value,
  presence,
  onChange,
}: {
  value: FamilySummaryDraftValue;
  presence: number | null;
  onChange: (next: FamilySummaryDraftValue) => void;
}) {
  const suggestedEngagement = suggestFamilyEngagement(presence);

  function activateWith(patch: Partial<FamilySummaryDraftValue>) {
    onChange({
      ...value,
      enabled: true,
      engagement: value.enabled ? value.engagement : suggestedEngagement,
      ...patch,
    });
  }

  return (
    <div
      className="card flex flex-col gap-3"
      style={{ borderLeft: "4px solid var(--color-accent-2)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeartHandshake size={16} aria-hidden style={{ color: "var(--color-accent-2-600)" }} />
          <div>
            <div className="text-sm font-bold text-ink">Resumo para a família (opcional · 5s)</div>
            <p className="m-0 text-xs text-ink-soft">
              Aparece no Mural da Família em linguagem acolhedora — nunca mostra a evolução clínica.
            </p>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) =>
              onChange({
                ...value,
                enabled: e.target.checked,
                engagement: e.target.checked ? suggestedEngagement : value.engagement,
              })
            }
          />
          Enviar hoje
        </label>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-ink-soft">Como ficou na sessão?</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Como a criança ficou na sessão">
          {FAMILY_MOOD_OPTIONS.map((opt) => {
            const active = value.enabled && value.mood === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => activateWith({ mood: opt.value })}
                className={`btn btn-sm rounded-full text-xs ${active ? "btn-primary" : "btn-secondary"}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {value.enabled && (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-soft">
              Participação (pré-sugerida pela nota da sessão)
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Participação da criança">
              {FAMILY_ENGAGEMENT_OPTIONS.map((opt) => {
                const active = value.engagement === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => activateWith({ engagement: opt.value })}
                    className={`btn btn-sm rounded-full text-xs ${active ? "btn-primary" : "btn-secondary"}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-soft">Destaque positivo do dia</span>
            <div className="flex flex-wrap gap-1.5">
              {FAMILY_HIGHLIGHT_PRESETS.map((preset) => {
                const active = value.highlight.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => activateWith({ highlight: preset })}
                    className={`btn btn-sm rounded-full text-xs ${active ? "btn-primary" : "btn-secondary"}`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              maxLength={MAX_HIGHLIGHT_LENGTH}
              value={value.highlight}
              onChange={(e) => activateWith({ highlight: e.target.value })}
              placeholder="Ou escreva 1 frase curta positiva para os pais…"
              aria-label="Destaque positivo do dia para a família"
              className="input mt-1 text-sm"
            />
          </div>
        </>
      )}
    </div>
  );
}

/** Versão autônoma para sessões já assinadas: permite enviar ou editar o resumo da família em 3 cliques. */
export function StandaloneFamilySummaryCard({
  appointmentId,
  initial,
  presence,
}: {
  appointmentId: string;
  initial: { mood: FamilyMood; engagement: FamilyEngagement; highlight: string } | null;
  presence: number | null;
}) {
  const [open, setOpen] = useState(!initial);
  const [draft, setDraft] = useState<FamilySummaryDraftValue>({
    enabled: true,
    mood: initial?.mood ?? null,
    engagement: initial?.engagement ?? suggestFamilyEngagement(presence),
    highlight: initial?.highlight ?? "",
  });
  const [saved, setSaved] = useState(Boolean(initial));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const canSave = Boolean(draft.mood && draft.highlight.trim().length >= 3 && !pending);

  if (!open && saved) {
    return (
      <div className="card mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <Check size={16} aria-hidden style={{ color: "var(--status-realizada)" }} />
          <span className="font-semibold text-ink">Resumo de hoje enviado no Mural da Família</span>
        </div>
        <button type="button" className="btn btn-secondary btn-sm text-xs" onClick={() => setOpen(true)}>
          Editar resumo
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <FamilySummaryFields
        value={{ ...draft, enabled: true }}
        presence={presence}
        onChange={(next) => {
          setDraft({ ...next, enabled: true });
          setError(null);
        }}
      />
      {error && (
        <p role="alert" className="m-0 text-xs text-status-negative-text">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {saved && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!canSave}
          onClick={() => {
            if (!draft.mood) return;
            setError(null);
            startTransition(async () => {
              const res = await upsertFamilySessionSummary(appointmentId, {
                mood: draft.mood!,
                engagement: draft.engagement,
                highlight: draft.highlight,
              });
              if (!res.success) {
                setError(res.error);
                return;
              }
              setSaved(true);
              setOpen(false);
            });
          }}
        >
          {pending ? "Salvando…" : saved ? "Atualizar resumo da família" : "Enviar resumo para a família"}
        </button>
      </div>
    </div>
  );
}
