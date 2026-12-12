import { X, Search } from "lucide-react";
import type { FilterKey, GroupMode } from "./today-agenda-filters";

const GROUP_OPTIONS: { mode: GroupMode; label: string }[] = [
  { mode: "lista", label: "Lista" },
  { mode: "profissional", label: "Por terapeuta" },
  { mode: "sala", label: "Por sala" },
];

export function TodayAgendaToolbar({
  filters,
  filter,
  onFilterChange,
  searchRaw,
  onSearchChange,
  groupMode,
  onGroupModeChange,
}: {
  filters: { key: FilterKey; label: string; count: number }[];
  filter: FilterKey;
  onFilterChange: (key: FilterKey) => void;
  searchRaw: string;
  onSearchChange: (value: string) => void;
  groupMode: GroupMode;
  onGroupModeChange: (mode: GroupMode) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => onFilterChange(f.key)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2 ${
              filter === f.key
                ? "border-teal-700 bg-teal-700 text-white shadow-xs"
                : "border-slate-300 bg-[#F1F5F9] text-[#334155] hover:border-slate-400 hover:bg-slate-200/80 hover:text-slate-900"
            }`}
          >
            {f.label} ({f.count})
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex items-center">
          <Search className="absolute left-2.5 h-3.5 w-3.5 text-slate-500 pointer-events-none" />
          <input
            type="text"
            value={searchRaw}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar por paciente…"
            className="input pl-8 pr-8 w-52 text-xs text-slate-800 placeholder:text-slate-500 border-slate-300 focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-1"
          />
          {searchRaw.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2.5 text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-600"
              aria-label="Limpar busca"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="seg">
          {GROUP_OPTIONS.map((g) => (
            <label key={g.mode} className="seg-opt cursor-pointer text-slate-700">
              <input
                type="radio"
                name="group-mode"
                checked={groupMode === g.mode}
                onChange={() => onGroupModeChange(g.mode)}
              />
              {g.label}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
