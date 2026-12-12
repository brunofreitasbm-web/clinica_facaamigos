"use client";

import { DAY_LABEL, FAMILY_DAYS, FAMILY_SHIFTS, SHIFT_LABEL, type FamilyDay, type FamilyShift } from "@/lib/devolutiva-availability-pure";

const BASE = "inline-flex min-h-[44px] min-w-[56px] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-bold transition-colors";
const ON = "border-chart-strong bg-chart-strong text-white";
const OFF = "border-neutral-400 bg-white text-ink hover:bg-neutral-100";

/** Quadro de dias da semana e turnos. Mesmo visual na devolutiva e no PTS. */
export function AvailabilityPicker({
  days,
  shifts,
  onDays,
  onShifts,
  disabled = false,
}: {
  days: FamilyDay[];
  shifts: FamilyShift[];
  onDays?: (d: FamilyDay[]) => void;
  onShifts?: (s: FamilyShift[]) => void;
  disabled?: boolean;
}) {
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2 text-sm font-semibold text-ink">Dias da semana</legend>
        <div className="flex flex-wrap gap-2">
          {FAMILY_DAYS.map((d) => {
            const on = days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} disabled={disabled} onClick={() => onDays?.(toggle(days, d))} className={`${BASE} ${on ? ON : OFF} disabled:cursor-default`}>
                {on && <span aria-hidden>✓</span>}
                {DAY_LABEL[d]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2 text-sm font-semibold text-ink">Turnos</legend>
        <div className="flex flex-wrap gap-2">
          {FAMILY_SHIFTS.map((s) => {
            const on = shifts.includes(s);
            return (
              <button key={s} type="button" aria-pressed={on} disabled={disabled} onClick={() => onShifts?.(toggle(shifts, s))} className={`${BASE} ${on ? ON : OFF} disabled:cursor-default`}>
                {on && <span aria-hidden>✓</span>}
                {SHIFT_LABEL[s]}
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
