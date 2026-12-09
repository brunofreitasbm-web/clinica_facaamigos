"use client";

import { useState } from "react";
import { PLAYGROUND_DEFAULT_DURATION, PLAYGROUND_VISIT_DURATIONS } from "@/lib/playground/constants";
import Link from "next/link";
import { ArrowLeftRight, Check, MessageCircle, Plus, X } from "lucide-react";
import {
  markConfirmationSent,
  cancelVisit,
  createSeries,
  extendSeries,
  releaseSeries,
  relocateSeries,
  rescheduleVisit,
} from "./actions";
import { useAction } from "./use-action";

type PatientOption = { id: string; full_name: string };
type LocationOption = { id: string; name: string };
type VisitDraft = { date: string; time: string; durationMin: number };
const emptyVisit = (): VisitDraft => ({ date: "", time: "", durationMin: PLAYGROUND_DEFAULT_DURATION });

/** Turno escolhido na grade: o modal abre com local, data e hora já preenchidos. */
export type SeriesPreset = { locationId: string; date: string; time: string; warning?: string };

export function NewSeriesDialog({
  patients,
  locations,
  preset,
  onClose,
  hideTrigger = false,
}: {
  patients: PatientOption[];
  locations: LocationOption[];
  preset?: SeriesPreset;
  onClose?: () => void;
  hideTrigger?: boolean;
}) {
  const [open, setOpen] = useState(!!preset);
  const [patientId, setPatientId] = useState("");
  const [locationId, setLocationId] = useState(preset?.locationId ?? locations[0]?.id ?? "");
  const [visits, setVisits] = useState<VisitDraft[]>([
    preset ? { date: preset.date, time: preset.time, durationMin: PLAYGROUND_DEFAULT_DURATION } : emptyVisit(),
  ]);
  const close = () => {
    setOpen(false);
    onClose?.();
  };
  const { pending, error, run, setError } = useAction();

  function update(i: number, patch: Partial<VisitDraft>) {
    setVisits((cur) => cur.map((v, idx) => (idx === i ? { ...v, ...patch } : v)));
  }
  function submit(release: boolean) {
    run(
      () => createSeries({ patientId, locationId, visits, release }),
      () => {
        close();
        setPatientId("");
        setVisits([emptyVisit()]);
      },
    );
  }

  return (
    <>
      {!hideTrigger && (
        <button type="button" className="btn btn-primary flex items-center gap-2" onClick={() => setOpen(true)}>
          <Plus size={16} /> Nova avaliação
        </button>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !pending && close()}>
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="m-0">Nova avaliação em ambiente naturalístico</h3>
              <button type="button" aria-label="Fechar" className="btn btn-secondary" onClick={close}>
                <X size={16} />
              </button>
            </div>

            {locations.length === 0 ? (
              <p className="text-sm text-ink-faint">
                Cadastre ao menos um local em &ldquo;Locais de avaliação&rdquo;, nesta página, antes de agendar.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
                  Criança
                  <select className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                    <option value="" disabled>
                      Selecione a criança
                    </option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
                  Local
                  <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>

                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-xs font-semibold text-ink-faint">Visitas</legend>
                  {visits.map((v, i) => (
                    <div key={i} className="grid grid-cols-[auto_1fr_1fr_auto_auto] items-center gap-2">
                      <span className="tabular-figure text-xs font-bold text-ink-faint">{i + 1}ª</span>
                      <input type="date" className="input" value={v.date} onChange={(e) => update(i, { date: e.target.value })} />
                      <input type="time" className="input" value={v.time} onChange={(e) => update(i, { time: e.target.value })} />
                      <select
                        className="input"
                        value={v.durationMin}
                        onChange={(e) => update(i, { durationMin: Number(e.target.value) })}
                        aria-label="Duração"
                      >
                        {PLAYGROUND_VISIT_DURATIONS.map((m) => (
                          <option key={m} value={m}>
                            {m / 60}h
                          </option>
                        ))}
                      </select>
                      {visits.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`Remover ${i + 1}ª visita`}
                          className="btn btn-secondary"
                          onClick={() => setVisits((cur) => cur.filter((_, idx) => idx !== i))}
                        >
                          <X size={14} />
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                  <div>
                    <button type="button" className="btn btn-secondary" onClick={() => setVisits((cur) => [...cur, emptyVisit()])}>
                      Adicionar visita
                    </button>
                  </div>
                </fieldset>

                {preset?.warning && (
                  <p className="text-xs font-semibold" style={{ color: "var(--status-falta)" }}>{preset.warning}</p>
                )}
                {error && <p className="text-xs" style={{ color: "var(--status-falta)" }}>{error}</p>}

                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => { setError(null); submit(false); }}>
                    Salvar rascunho
                  </button>
                  <button type="button" className="btn btn-primary" disabled={pending} onClick={() => submit(true)}>
                    {pending ? "Liberando…" : "Liberar para avaliação"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Seletor compacto de data e hora (e duração, ao adicionar visita), usado em remarcar e prorrogar. */
function DateTimeInline({
  label,
  onSubmit,
  pending,
  withDuration = false,
}: {
  label: string;
  onSubmit: (date: string, time: string, durationMin: number) => void;
  pending: boolean;
  withDuration?: boolean;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [durationMin, setDurationMin] = useState<number>(PLAYGROUND_DEFAULT_DURATION);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" />
      <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Horário" />
      {withDuration && (
        <select className="input" value={durationMin} onChange={(e) => setDurationMin(Number(e.target.value))} aria-label="Duração">
          {PLAYGROUND_VISIT_DURATIONS.map((m) => (
            <option key={m} value={m}>
              {m / 60}h
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={pending || !date || !time}
        onClick={() => onSubmit(date, time, durationMin)}
      >
        {pending ? "Salvando…" : label}
      </button>
    </div>
  );
}

export type RowAction = "reagendar" | "prorrogar" | "liberar" | null;

/** Ação da linha da fila: uma só, a que resolve aquele problema. */
export function QueueRowAction({
  action,
  seriesId,
  visitId,
}: {
  action: RowAction;
  seriesId: string;
  visitId: string | null;
}) {
  const { pending, error, run } = useAction();
  if (!action) return null;
  return (
    <div className="flex flex-col items-end gap-1">
      {action === "liberar" && (
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => releaseSeries(seriesId))}>
          {pending ? "Liberando…" : "Liberar para avaliação"}
        </button>
      )}
      {action === "reagendar" && visitId && (
        <DateTimeInline label="Remarcar visita" pending={pending} onSubmit={(d, t) => run(() => rescheduleVisit(visitId, d, t))} />
      )}
      {action === "prorrogar" && (
        <DateTimeInline
          label="Adicionar visita"
          withDuration
          pending={pending}
          onSubmit={(d, t, m) => run(() => extendSeries(seriesId, d, t, m))}
        />
      )}
      {error && <p className="text-xs" style={{ color: "var(--status-falta)" }}>{error}</p>}
    </div>
  );
}

/** Ações da criança dentro do quadro: Liberar (se aguarda o OK), remanejar local, adicionar visita e o X que tira o agendamento. */
export function VisitRowActions({
  visitId,
  seriesId,
  locationId,
  locations,
  canRelocate,
  needsRelease,
  canExtend,
  confirmationHref,
  confirmationSentAt,
  patientId,
}: {
  visitId: string;
  seriesId: string;
  locationId: string;
  locations: LocationOption[];
  canRelocate: boolean;
  needsRelease: boolean;
  canExtend: boolean;
  confirmationHref: string | null;
  confirmationSentAt: string | null;
  patientId: string;
}) {
  const { pending, error, run } = useAction();
  const [extending, setExtending] = useState(false);
  const [relocating, setRelocating] = useState(false);
  const otherLocations = locations.filter((l) => l.id !== locationId);
  const [targetLocationId, setTargetLocationId] = useState(otherLocations[0]?.id ?? "");
  function openConfirmation() {
    if (!confirmationHref) return;
    window.open(confirmationHref, "_blank", "noopener");
    run(() => markConfirmationSent(visitId));
  }
  return (
    <>
      <span className="flex shrink-0 flex-wrap items-center gap-1">
        {needsRelease && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => releaseSeries(seriesId))}>
            Liberar
          </button>
        )}
        {canRelocate && otherLocations.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary flex items-center gap-1"
            style={{ padding: "2px 8px" }}
            disabled={pending}
            onClick={() => {
              setExtending(false);
              setTargetLocationId(otherLocations[0]?.id ?? "");
              setRelocating((v) => !v);
            }}
            title="Remanejar para outro local de avaliação"
          >
            <ArrowLeftRight size={14} /> Remanejar
          </button>
        )}
        {canExtend && (
          <button
            type="button"
            className="btn btn-secondary flex items-center gap-1"
            style={{ padding: "2px 8px" }}
            onClick={() => {
              setRelocating(false);
              setExtending((v) => !v);
            }}
          >
            <Plus size={14} /> Visita
          </button>
        )}
        {!confirmationHref ? (
          <Link
            href={`/recepcao/pacientes/${patientId}`}
            className="text-xs font-semibold underline"
            style={{ color: "var(--status-falta)" }}
          >
            Sem telefone: cadastrar
          </Link>
        ) : confirmationSentAt ? (
          <>
            <span className="flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--status-confirmada)" }}>
              <Check size={14} /> Confirmado {confirmationSentAt}
            </span>
            <button type="button" className="btn btn-secondary text-xs" style={{ padding: "2px 6px" }} disabled={pending} onClick={openConfirmation}>
              Reenviar
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-secondary flex items-center gap-1"
            style={{ padding: "2px 8px" }}
            disabled={pending}
            onClick={openConfirmation}
          >
            <MessageCircle size={14} /> Confirmar
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: "2px 6px" }}
          disabled={pending}
          aria-label="Cancelar este agendamento"
          title="Cancelar este agendamento"
          onClick={() => run(() => cancelVisit(visitId))}
        >
          <X size={14} />
        </button>
      </span>
      {relocating && otherLocations.length > 0 && (
        <div className="flex w-full flex-wrap items-center gap-2 pt-1">
          <select
            className="input text-xs"
            aria-label="Novo local de avaliação"
            value={targetLocationId}
            onChange={(e) => setTargetLocationId(e.target.value)}
            disabled={pending}
          >
            {otherLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary text-xs"
            disabled={pending || !targetLocationId}
            onClick={() => run(() => relocateSeries(seriesId, targetLocationId), () => setRelocating(false))}
          >
            {pending ? "Movendo…" : "Mover local"}
          </button>
          <button type="button" className="btn btn-secondary text-xs" disabled={pending} onClick={() => setRelocating(false)}>
            Cancelar
          </button>
        </div>
      )}
      {extending && (
        <div className="w-full">
          <DateTimeInline
            label="Adicionar visita"
            withDuration
            pending={pending}
            onSubmit={(d, t, m) => run(() => extendSeries(seriesId, d, t, m), () => setExtending(false))}
          />
        </div>
      )}
      {error && <p className="w-full text-xs" style={{ color: "var(--status-falta)" }}>{error}</p>}
    </>
  );
}
