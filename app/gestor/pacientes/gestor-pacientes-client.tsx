"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { PatientRow } from "../cadastros/data";
import { QuickActionsBar } from "@/components/quick-actions-bar";
import { PageContainer } from "@/components/page-container";
import { PatientDemographicFilters } from "@/components/patient-demographic-filters";
import { PATIENT_STATUS_LABEL } from "@/lib/patient-status";
import {
  collectInsurerOptions,
  computeAgeYears,
  genderLabel,
  matchesAgeBucket,
  matchesGenderFilter,
  matchesInsurerFilter,
} from "@/lib/patient-filters-pure";

const PATIENT_STATUS_TAG: Record<string, string> = {
  interessado: "st-agendada",
  avaliacao: "st-agendada",
  ativo: "st-realizada",
  pausado: "st-em-atendimento",
  alta: "st-confirmada",
  evadido: "st-falta",
};

export function GestorPacientesClient({
  patients,
  initialQuery,
}: {
  patients: PatientRow[];
  initialQuery: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [insurer, setInsurer] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");

  const insurerOptions = useMemo(() => collectInsurerOptions(patients.map((p) => p.insurerName)), [patients]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return patients.filter((p) => {
      if (needle && !p.name.toLowerCase().includes(needle) && !p.guardianName.toLowerCase().includes(needle)) {
        return false;
      }
      if (!matchesInsurerFilter(p.insurerName, insurer)) return false;
      if (!matchesAgeBucket(p.birthDate, age)) return false;
      if (!matchesGenderFilter(p.sexo, gender)) return false;
      return true;
    });
  }, [patients, query, insurer, age, gender]);

  const clearAll = () => {
    setInsurer("");
    setAge("");
    setGender("");
  };

  return (
    <>
      <div className="flex flex-col gap-3 px-6 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar paciente ou responsável..."
              aria-label="Buscar paciente ou responsável"
              className="input min-h-[44px] w-full pl-9 text-sm"
            />
          </div>
          <Link href="/recepcao/pacientes/novo" className="btn btn-primary">
            Novo paciente
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <PatientDemographicFilters
            insurerOptions={insurerOptions}
            insurer={insurer}
            age={age}
            gender={gender}
            onInsurerChange={setInsurer}
            onAgeChange={setAge}
            onGenderChange={setGender}
            onClear={clearAll}
          />
          <span className="text-xs font-medium text-ink-faint">
            {filtered.length} de {patients.length} paciente{patients.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      <PageContainer>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Responsável</th>
                <th>Nascimento / Idade</th>
                <th>Gênero</th>
                <th>Plano de Saúde</th>
                <th>Terapeuta principal</th>
                <th>Status</th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const ageYears = computeAgeYears(p.birthDate);
                return (
                  <tr key={p.id}>
                    <td className="font-semibold">
                      <Link href={`/gestor/pacientes/${p.id}`}>{p.name}</Link>
                    </td>
                    <td>{p.guardianName}</td>
                    <td>
                      {p.birthDateLabel}
                      {ageYears !== null && <span className="ml-1.5 text-xs text-ink-faint">({ageYears}a)</span>}
                    </td>
                    <td>{genderLabel(p.sexo)}</td>
                    <td>{p.insurerName}</td>
                    <td>{p.primaryTherapistName}</td>
                    <td>
                      <span className={`tag-status ${PATIENT_STATUS_TAG[p.status] ?? "st-cancelada"}`}>
                        {PATIENT_STATUS_LABEL[p.status] ?? p.status}
                      </span>
                    </td>
                    <td className="text-right">
                      <QuickActionsBar
                        profile={{ href: `/gestor/pacientes/${p.id}`, title: `Ficha completa de ${p.name}` }}
                        edit={{ href: `/gestor/pacientes/${p.id}`, title: `Editar paciente ${p.name}` }}
                        schedule={{ href: `/gestor/pacientes/${p.id}`, title: `Agenda de ${p.name}` }}
                      />
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-ink-faint">
                    {patients.length === 0
                      ? "Nenhum paciente cadastrado ainda."
                      : "Nenhum paciente encontrado com os filtros aplicados."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </PageContainer>
    </>
  );
}
