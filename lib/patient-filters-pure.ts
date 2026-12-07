// Filtros demográficos compartilhados entre todas as telas de Pacientes
// (Gestão, Recepção e Terapeuta). Sem React e sem banco, para testes puros.

export type PatientAgeBucket = "" | "0-3" | "4-6" | "7-11" | "12-17" | "18+";
export type PatientGenderFilter = "" | "F" | "M" | "outro" | "nao_informado";

export const PATIENT_AGE_BUCKETS: ReadonlyArray<{ value: PatientAgeBucket; label: string }> = [
  { value: "", label: "Todas as idades" },
  { value: "0-3", label: "0 a 3 anos" },
  { value: "4-6", label: "4 a 6 anos" },
  { value: "7-11", label: "7 a 11 anos" },
  { value: "12-17", label: "12 a 17 anos" },
  { value: "18+", label: "18+ anos" },
];

export const PATIENT_GENDER_OPTIONS: ReadonlyArray<{ value: PatientGenderFilter; label: string }> = [
  { value: "", label: "Todos os gêneros" },
  { value: "F", label: "Feminino" },
  { value: "M", label: "Masculino" },
  { value: "outro", label: "Outro" },
  { value: "nao_informado", label: "Não informado" },
];

export function genderLabel(sexo: string | null | undefined): string {
  const norm = (sexo ?? "").trim();
  if (norm === "F" || norm.toLowerCase() === "feminino") return "Feminino";
  if (norm === "M" || norm.toLowerCase() === "masculino") return "Masculino";
  if (norm.toLowerCase() === "outro") return "Outro";
  return "—";
}

export function normalizeGenderCode(sexo: string | null | undefined): "F" | "M" | "outro" | "nao_informado" {
  const norm = (sexo ?? "").trim().toLowerCase();
  if (norm === "f" || norm === "feminino") return "F";
  if (norm === "m" || norm === "masculino") return "M";
  if (norm === "outro") return "outro";
  return "nao_informado";
}

/** Idade em anos completos (YYYY-MM-DD ou ISO). Retorna null se inválida ou ausente. */
export function computeAgeYears(birthDate: string | null | undefined, now: Date = new Date()): number | null {
  if (!birthDate) return null;
  const datePart = birthDate.split("T")[0];
  const parts = datePart.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  let age = now.getFullYear() - y;
  const curMonth = now.getMonth() + 1;
  const curDay = now.getDate();
  if (curMonth < m || (curMonth === m && curDay < d)) age -= 1;
  return age >= 0 ? age : null;
}

export function matchesAgeBucket(
  birthDate: string | null | undefined,
  bucket: string,
  now: Date = new Date(),
): boolean {
  if (!bucket) return true;
  const age = computeAgeYears(birthDate, now);
  if (age === null) return false;
  switch (bucket) {
    case "0-3":
      return age <= 3;
    case "4-6":
      return age >= 4 && age <= 6;
    case "7-11":
      return age >= 7 && age <= 11;
    case "12-17":
      return age >= 12 && age <= 17;
    case "18+":
      return age >= 18;
    default:
      return true;
  }
}

export function matchesGenderFilter(sexo: string | null | undefined, genderFilter: string): boolean {
  if (!genderFilter) return true;
  return normalizeGenderCode(sexo) === genderFilter;
}

export function matchesInsurerFilter(insurerName: string | null | undefined, insurerFilter: string): boolean {
  if (!insurerFilter) return true;
  return (insurerName ?? "").trim().toLowerCase() === insurerFilter.trim().toLowerCase();
}

export function collectInsurerOptions(names: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Map<string, string>();
  for (const raw of names) {
    const clean = (raw ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
}
