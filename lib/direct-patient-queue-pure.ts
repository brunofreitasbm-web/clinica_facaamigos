// lib/direct-patient-queue-pure.ts
// Paciente cadastrado direto pela recepção ("Novo paciente") que ainda espera a guia do plano.
// Não tem rascunho de WhatsApp, então não cabe na Fila de entrada por rascunho: entra como item de paciente.
// PURO: sem I/O e sem imports com alias `@/` (testado em tests/direct-patient-queue-pure.test.ts).

export const PLAN_UNDEFINED_LABEL = "A definir";

export type DirectPatientRow = {
  id: string;
  full_name: string;
  created_at: string;
  evaluated_at: string | null;
  first_session_at: string | null;
  guardians: { full_name: string; phone: string | null }[];
  patient_insurance: { is_private: boolean; insurer_name: string | null }[];
};

/** Quem já está andando por outro caminho e, por isso, não pode virar item de paciente na Fila. */
export type DirectPatientExclusions = {
  withActiveAuthorization: ReadonlySet<string>;
  withEvaluationScheduled: ReadonlySet<string>;
  withOpenDraft: ReadonlySet<string>;
};

export type DirectPatientAwaitingPlan = {
  patientId: string;
  patientName: string;
  createdAt: string;
  guardianName: string | null;
  guardianPhone: string | null;
  /** Nome do convênio ou "A definir" quando ainda não se sabe o plano. */
  planLabel: string;
  /** false = falta definir o plano (convênio ou particular): é a primeira pendência do item. */
  planKnown: boolean;
};

/**
 * Entra: paciente em "avaliacao" sem guia ativa, sem avaliação marcada, sem rascunho aberto, ainda não
 * avaliado nem em sessão e que não é particular (particular vai direto para a Agenda de 1ª avaliação).
 * Mais antigo primeiro: quem espera há mais tempo aparece antes.
 */
export function pickDirectPatientsAwaitingPlan(
  rows: DirectPatientRow[],
  excluded: DirectPatientExclusions,
): DirectPatientAwaitingPlan[] {
  return rows
    .filter((p) => {
      if (p.evaluated_at || p.first_session_at) return false;
      if (excluded.withActiveAuthorization.has(p.id)) return false;
      if (excluded.withEvaluationScheduled.has(p.id)) return false;
      if (excluded.withOpenDraft.has(p.id)) return false;
      if (p.patient_insurance.some((i) => i.is_private)) return false;
      return true;
    })
    .map((p) => {
      const insurerName = p.patient_insurance.map((i) => i.insurer_name?.trim()).find((n): n is string => Boolean(n)) ?? null;
      const guardian = p.guardians[0] ?? null;
      return {
        patientId: p.id,
        patientName: p.full_name,
        createdAt: p.created_at,
        guardianName: guardian?.full_name?.trim() || null,
        guardianPhone: guardian?.phone?.trim() || null,
        planLabel: insurerName ?? PLAN_UNDEFINED_LABEL,
        planKnown: insurerName !== null,
      };
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
