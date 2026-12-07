"use client";

import { X } from "lucide-react";
import { PATIENT_AGE_BUCKETS, PATIENT_GENDER_OPTIONS } from "@/lib/patient-filters-pure";

interface PatientDemographicFiltersProps {
  insurerOptions: string[];
  insurer: string;
  age: string;
  gender: string;
  onInsurerChange: (value: string) => void;
  onAgeChange: (value: string) => void;
  onGenderChange: (value: string) => void;
  onClear?: () => void;
}

export function PatientDemographicFilters({
  insurerOptions,
  insurer,
  age,
  gender,
  onInsurerChange,
  onAgeChange,
  onGenderChange,
  onClear,
}: PatientDemographicFiltersProps) {
  const hasActive = Boolean(insurer || age || gender);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Filtrar por plano de saúde"
        value={insurer}
        onChange={(e) => onInsurerChange(e.target.value)}
        className="min-h-[44px] rounded-lg border border-paper-line-strong bg-paper/80 px-3 py-2 text-sm text-ink font-medium transition-all focus:border-accent focus:outline-none cursor-pointer"
      >
        <option value="">Todos os planos</option>
        {insurerOptions.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>

      <select
        aria-label="Filtrar por idade"
        value={age}
        onChange={(e) => onAgeChange(e.target.value)}
        className="min-h-[44px] rounded-lg border border-paper-line-strong bg-paper/80 px-3 py-2 text-sm text-ink font-medium transition-all focus:border-accent focus:outline-none cursor-pointer"
      >
        {PATIENT_AGE_BUCKETS.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
      </select>

      <select
        aria-label="Filtrar por gênero"
        value={gender}
        onChange={(e) => onGenderChange(e.target.value)}
        className="min-h-[44px] rounded-lg border border-paper-line-strong bg-paper/80 px-3 py-2 text-sm text-ink font-medium transition-all focus:border-accent focus:outline-none cursor-pointer"
      >
        {PATIENT_GENDER_OPTIONS.map((g) => (
          <option key={g.value} value={g.value}>
            {g.label}
          </option>
        ))}
      </select>

      {hasActive && onClear && (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-paper-line-strong bg-paper px-3 py-2 text-xs font-semibold text-ink-faint hover:text-ink cursor-pointer"
        >
          <X size={14} aria-hidden /> Limpar filtros
        </button>
      )}
    </div>
  );
}
