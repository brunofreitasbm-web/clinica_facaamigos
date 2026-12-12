"use client";

export type SpecialtyOption = { value: string; label: string };

/** Especialidades fechadas no particular: marca uma ou mais. */
export function SpecialtyChips({
  options,
  selected,
  onChange,
}: {
  options: SpecialtyOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <fieldset>
      <legend className="text-xs font-medium text-neutral-700">
        O que o paciente fechou <span className="text-status-negative-text">*</span>
      </legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((v) => v !== o.value) : [...selected, o.value])}
              className={`min-h-9 rounded-full border px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-chart-strong ${
                on ? "border-chart-strong bg-chart-strong text-white" : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
              }`}
            >
              {on ? "✓ " : ""}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
