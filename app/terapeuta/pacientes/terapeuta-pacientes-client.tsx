"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { TherapistPatientItem } from "@/lib/therapist-patients";
import { PatientDemographicFilters } from "@/components/patient-demographic-filters";
import {
  collectInsurerOptions,
  computeAgeYears,
  genderLabel,
  matchesAgeBucket,
  matchesGenderFilter,
  matchesInsurerFilter,
} from "@/lib/patient-filters-pure";

export function TerapeutaPacientesClient({ patients }: { patients: TherapistPatientItem[] }) {
  const [query, setQuery] = useState("");
  const [insurer, setInsurer] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");

  const insurerOptions = useMemo(() => collectInsurerOptions(patients.map((p) => p.insurer_name)), [patients]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return patients.filter((p) => {
      if (needle && !p.full_name.toLowerCase().includes(needle)) return false;
      if (!matchesInsurerFilter(p.insurer_name, insurer)) return false;
      if (!matchesAgeBucket(p.birth_date, age)) return false;
      if (!matchesGenderFilter(p.sexo, gender)) return false;
      return true;
    });
  }, [patients, query, insurer, age, gender]);

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-4 px-5 pt-4 sm:px-10 md:max-w-[900px]">
      {patients.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="relative w-full max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar paciente..."
              aria-label="Buscar paciente"
              className="input min-h-[44px] w-full pl-9 text-sm"
            />
          </div>
          <PatientDemographicFilters
            insurerOptions={insurerOptions}
            insurer={insurer}
            age={age}
            gender={gender}
            onInsurerChange={setInsurer}
            onAgeChange={setAge}
            onGenderChange={setGender}
            onClear={() => {
              setInsurer("");
              setAge("");
              setGender("");
            }}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-3">
        {patients.length === 0 && (
          <p className="text-base text-ink-faint md:col-span-2">Nenhum paciente vinculado a você ainda.</p>
        )}
        {patients.length > 0 && filtered.length === 0 && (
          <p className="text-sm text-ink-faint md:col-span-2">Nenhum paciente encontrado com os filtros selecionados.</p>
        )}
        {filtered.map((p) => {
          const ageYears = computeAgeYears(p.birth_date);
          const gLabel = genderLabel(p.sexo);
          const metaParts = [
            p.insurer_name,
            ageYears !== null ? `${ageYears} anos` : null,
            gLabel !== "—" ? gLabel : null,
          ].filter(Boolean);
          return (
            <Link
              key={p.id}
              href={`/terapeuta/paciente/${p.id}`}
              className="flex items-center justify-between gap-2 border-b py-3.5 no-underline md:rounded-xl md:border md:border-paper-line md:bg-paper md:px-4 md:py-3.5 md:shadow-2xs md:transition md:hover:border-accent-1 md:hover:bg-paper-surface"
              style={{ borderColor: "var(--color-divider)", color: "var(--color-text)" }}
            >
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold" style={{ fontFamily: "var(--font-heading)" }}>
                  {p.full_name}
                </div>
                {metaParts.length > 0 && <div className="text-xs text-ink-faint">{metaParts.join(" · ")}</div>}
              </div>
              <span className="shrink-0 text-sm text-ink-faint">Ver ficha →</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
