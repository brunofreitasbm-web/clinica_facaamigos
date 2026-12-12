import { toggleInSet, GUIA_STATUS_OPTIONS, TURNO_OPTIONS, type AdvancedSelection } from "./today-agenda-filters";

type Option = { id: string; label: string };

function FilterGroup({
  title,
  minWidthClass,
  selected,
  options,
  emptyMessage,
  onToggle,
}: {
  title: string;
  minWidthClass: string;
  selected: Set<string>;
  options: Option[];
  emptyMessage?: string;
  onToggle: (id: string) => void;
}) {
  return (
    <details className={minWidthClass} open={selected.size > 0 ? true : undefined}>
      <summary className="cursor-pointer text-xs font-bold text-ink select-none">
        {title} {selected.size > 0 ? `(${selected.size})` : ""}
      </summary>
      <div className="mt-1.5 flex flex-col gap-1 max-h-40 overflow-y-auto pr-1">
        {emptyMessage && options.length === 0 && <p className="text-xs text-ink-faint italic">{emptyMessage}</p>}
        {options.map((o) => (
          <label
            key={o.id}
            className="flex items-center gap-2 px-2 py-1.5 rounded-md text-xs font-medium text-ink hover:bg-neutral-200/60 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-teal-600"
          >
            <input
              type="checkbox"
              checked={selected.has(o.id)}
              onChange={() => onToggle(o.id)}
              className="h-4 w-4 rounded border-neutral-300 text-teal-600 focus:ring-teal-600 cursor-pointer"
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

export function TodayAgendaAdvancedFilters({
  selection,
  onChange,
  therapistOptions,
  disciplineOptions,
  activeFilterCount,
  onClearAll,
}: {
  selection: AdvancedSelection;
  onChange: (patch: Partial<AdvancedSelection>) => void;
  therapistOptions: { id: string; name: string }[];
  disciplineOptions: string[];
  activeFilterCount: number;
  onClearAll: () => void;
}) {
  return (
    <details className="rounded-xl border border-neutral-200 bg-white shadow-2xs transition-all" open={activeFilterCount > 0 ? true : undefined}>
      <summary className="flex cursor-pointer items-center justify-between px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-ink-soft hover:text-ink select-none">
        <div className="flex items-center gap-2">
          <span>Filtros avançados</span>
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-800">
              {activeFilterCount} ativo{activeFilterCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClearAll();
            }}
            className="text-xs font-semibold text-status-negative-text hover:text-status-negative-text hover:underline cursor-pointer"
          >
            Limpar filtros
          </button>
        )}
      </summary>
      <div className="flex flex-wrap items-start gap-6 border-t border-neutral-200 p-3.5 bg-neutral-100/40 rounded-b-xl">
        <FilterGroup
          title="Terapeutas"
          minWidthClass="min-w-[170px]"
          selected={selection.therapistIds}
          options={therapistOptions.map((t) => ({ id: t.id, label: t.name }))}
          emptyMessage="Nenhum hoje."
          onToggle={(id) => onChange({ therapistIds: toggleInSet(selection.therapistIds, id) })}
        />
        <FilterGroup
          title="Especialidades"
          minWidthClass="min-w-[170px]"
          selected={selection.disciplines}
          options={disciplineOptions.map((d) => ({ id: d, label: d }))}
          emptyMessage="Nenhuma hoje."
          onToggle={(id) => onChange({ disciplines: toggleInSet(selection.disciplines, id) })}
        />
        <FilterGroup
          title="Status da Guia"
          minWidthClass="min-w-[170px]"
          selected={selection.guiaStatus}
          options={GUIA_STATUS_OPTIONS}
          onToggle={(id) => onChange({ guiaStatus: toggleInSet(selection.guiaStatus, id) })}
        />
        <FilterGroup
          title="Turno"
          minWidthClass="min-w-[150px]"
          selected={selection.turnos}
          options={TURNO_OPTIONS}
          onToggle={(id) => onChange({ turnos: toggleInSet(selection.turnos, id) })}
        />
      </div>
    </details>
  );
}
