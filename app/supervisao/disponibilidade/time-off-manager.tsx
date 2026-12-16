"use client";

import { useState, useTransition } from "react";
import { HelpHint } from "@/components/ui/help-hint";
import { addTimeOff, removeTimeOff } from "./actions";

export type TimeOffRow = {
  id: string;
  profile_id: string | null;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  reason: string;
};

const brDate = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const inputClass = "mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-sm text-ink";

export function TimeOffManager({
  therapists,
  rows,
}: {
  therapists: { id: string; full_name: string }[];
  rows: TimeOffRow[];
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const nameOf = (id: string | null) => (id ? (therapists.find((t) => t.id === id)?.full_name ?? "Terapeuta") : "Todos os terapeutas");

  function submit(formData: FormData) {
    startTransition(async () => {
      const res = await addTimeOff(formData);
      setMessage(res.success ? { error: false, text: "Bloqueio salvo. O bot não oferece nem aloca nesse período." } : { error: true, text: res.error });
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      const res = await removeTimeOff(id);
      setMessage(res.success ? { error: false, text: "Bloqueio removido." } : { error: true, text: res.error });
    });
  }

  return (
    <section className="mt-8 flex flex-col gap-4">
      <h2 className="flex items-center gap-1 text-sm font-bold text-ink">
        Bloquear datas ou períodos
        <HelpHint
          label="Sobre bloqueios"
          text="O bot não oferece nem aloca nenhuma avaliação no período bloqueado. Atendimentos já marcados não são alterados."
        />
      </h2>
      <form action={submit} className="grid gap-3 rounded-lg border border-paper-line-strong bg-white p-5 shadow-sm sm:grid-cols-6">
        <label className="text-xs font-semibold text-ink-soft sm:col-span-2">
          Quem
          <select name="profile_id" defaultValue="" className={inputClass}>
            <option value="">Todos os terapeutas</option>
            {therapists.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-ink-soft">
          De
          <input type="date" name="start_date" required className={inputClass} />
        </label>
        <label className="text-xs font-semibold text-ink-soft">
          Até (opcional)
          <input type="date" name="end_date" className={inputClass} />
        </label>
        <label className="text-xs font-semibold text-ink-soft">
          Das (opcional)
          <input type="time" name="start_time" className={inputClass} />
        </label>
        <label className="text-xs font-semibold text-ink-soft">
          Até (opcional)
          <input type="time" name="end_time" className={inputClass} />
        </label>
        <label className="text-xs font-semibold text-ink-soft sm:col-span-4">
          Motivo
          <input name="reason" required maxLength={120} placeholder="Ex.: Férias" className={inputClass} />
        </label>
        <div className="flex items-end justify-end sm:col-span-2">
          <button type="submit" disabled={pending} className="btn btn-primary btn-sm disabled:opacity-50">
            {pending ? "Salvando…" : "Bloquear"}
          </button>
        </div>
      </form>

      {message && (
        <p className={`rounded-md border bg-white px-3 py-2 text-xs font-semibold ${message.error ? "border-status-negative text-status-negative-text" : "border-paper-line-strong text-ink-soft"}`}>
          {message.text}
        </p>
      )}

      {rows.length > 0 && (
        <ul className="divide-y divide-paper-line rounded-lg border border-paper-line-strong bg-white px-5 shadow-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>
                <strong className="tabular-nums">
                  {brDate(r.start_date)}
                  {r.end_date !== r.start_date && ` a ${brDate(r.end_date)}`}
                </strong>{" "}
                {r.start_time && r.end_time ? `${r.start_time.slice(0, 5)}–${r.end_time.slice(0, 5)}` : "dia inteiro"} · {nameOf(r.profile_id)} ·{" "}
                {r.reason}
              </span>
              <button type="button" disabled={pending} onClick={() => remove(r.id)} className="btn btn-secondary btn-sm disabled:opacity-50">
                Remover
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
