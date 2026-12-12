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
        className="input cursor-pointer"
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
        className="input cursor-pointer"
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
        className="input cursor-pointer"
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
          className="btn btn-secondary btn-sm"
        >
          <X size={14} aria-hidden /> Limpar filtros
        </button>
      )}
    </div>
  );
}
