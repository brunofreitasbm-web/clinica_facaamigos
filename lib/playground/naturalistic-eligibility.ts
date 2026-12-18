import type { Supa } from "@/lib/supa";

/**
 * Quem a Supervisão pode agendar para avaliação em ambiente naturalístico
 * (deliberação de 17/12/2026, com o ajuste do Bruno no mesmo dia).
 *
 * A regra nova (OK do avaliador na anamnese) vale só para quem ainda vai passar
 * pela avaliação. Quem já tinha passado antes da regra continua aparecendo como
 * antes, sem alterar nenhum dado: anamnese registrada, consulta de avaliação já
 * acontecida ou série no ambiente naturalístico, tudo antes do corte.
 */
export const NATURALISTIC_RULE_CUTOFF = "2026-12-18T03:00:00.000Z"; // 18/12/2026 00:00 em Belém

/** Status de consulta de avaliação que não contam como "já passou pela avaliação". */
const NOT_HELD = ["cancelada_clinica", "cancelada_terapeuta", "remarcada", "falta_familia"];

/**
 * Ids das crianças que podem ser agendadas. Com `patientId`, confere só ela.
 * Consultas em paralelo; as de antes do corte são um conjunto fixo e pequeno.
 */
export async function loadSchedulablePatientIds(supabase: Supa, patientId?: string): Promise<Set<string>> {
  let marked = supabase.from("patients").select("id").not("naturalistic_eligible_at", "is", null).limit(5000);
  let anamneses = supabase.from("anamneses").select("patient_id").lt("conducted_at", NATURALISTIC_RULE_CUTOFF).limit(5000);
  let evaluations = supabase
    .from("appointments")
    .select("patient_id")
    .eq("is_evaluation", true)
    .lt("starts_at", NATURALISTIC_RULE_CUTOFF)
    .not("status", "in", `(${NOT_HELD.join(",")})`)
    .limit(5000);
  let series = supabase.from("playground_series").select("patient_id").lt("created_at", NATURALISTIC_RULE_CUTOFF).limit(5000);
  if (patientId) {
    marked = marked.eq("id", patientId);
    anamneses = anamneses.eq("patient_id", patientId);
    evaluations = evaluations.eq("patient_id", patientId);
    series = series.eq("patient_id", patientId);
  }

  const [markedRes, anamneseRes, evaluationRes, seriesRes] = await Promise.all([marked, anamneses, evaluations, series]);

  // Sem a migration aplicada a consulta de marcados falha: segue só com o legado.
  const ids = new Set<string>((markedRes.data ?? []).map((r) => r.id));
  for (const res of [anamneseRes, evaluationRes, seriesRes]) {
    for (const r of res.data ?? []) ids.add(r.patient_id);
  }
  return ids;
}
