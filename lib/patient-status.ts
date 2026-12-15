/**
 * Definição única de "paciente ativo" nos painéis do gestor.
 * Decisão do dono (2026-11-06): ativo = em tratamento OU em avaliação.
 */
export const ACTIVE_PATIENT_STATUSES = ["ativo", "avaliacao"] as const;

export type PatientStage = "concluida" | "anamnese" | "autorizacao";

const OUT_OF_FLOW = ["alta", "evadido", "inativo", "desligado", "pausado", "arquivado"];

/**
 * Etapa excludente do paciente no painel operacional: devolutiva finalizada >
 * anamnese feita > aguardando autorização. Fora desses (inativos, autorizados
 * ainda sem anamnese) devolve null.
 */
export function classifyPatientStage(
  p: { status: string; evaluated_at: string | null },
  hasDevolutiva: boolean,
): PatientStage | null {
  if (OUT_OF_FLOW.includes(p.status)) return null;
  if (hasDevolutiva) return "concluida";
  if (p.evaluated_at) return "anamnese";
  if (p.status === "interessado" || p.status === "aguardando") return "autorizacao";
  return null;
}

export function countPatientStages(
  rows: { id: string; status: string; evaluated_at: string | null }[],
  devolutivaPatientIds: Set<string>,
): Record<PatientStage, number> {
  const out: Record<PatientStage, number> = { autorizacao: 0, anamnese: 0, concluida: 0 };
  for (const r of rows) {
    const s = classifyPatientStage(r, devolutivaPatientIds.has(r.id));
    if (s) out[s]++;
  }
  return out;
}

/** Rótulos de exibição dos status de paciente (nunca mostrar o valor cru na tela). */
export const PATIENT_STATUS_LABEL: Record<string, string> = {
  interessado: "Interessado",
  avaliacao: "Em avaliação",
  ativo: "Em tratamento",
  pausado: "Pausado",
  alta: "Alta",
  evadido: "Evadido",
};
