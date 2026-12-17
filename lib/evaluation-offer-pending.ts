import type { SupabaseClient } from "@supabase/supabase-js";
import { isEvaluationAlreadyDone } from "@/lib/evaluation-offer-session-pure";
import { OPEN_OFFER_STATUSES } from "@/lib/status-sets";

/**
 * A oferta de horários da 1ª avaliação "nunca saiu" para este paciente? Guia ativa e vigente,
 * responsável com telefone, nenhuma oferta aberta e nenhuma 1ª avaliação marcada/feita.
 * Cobre quem foi cadastrado à mão (sem rascunho nem conversa de chat): o "Plano autorizou"
 * da Fila, que normalmente dispara a oferta, nunca rodou para ele.
 */
export async function isEvaluationOfferPending(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  patientId: string,
): Promise<{ pending: boolean; reason?: "sem_guia" | "sem_telefone" | "oferta_aberta" | "ja_avaliado" }> {
  const today = new Date().toISOString().slice(0, 10);
  const [patientRes, guideRes, openOfferRes, evalRes, guardiansRes] = await Promise.all([
    supabase.from("patients").select("evaluated_at").eq("id", patientId).maybeSingle(),
    supabase
      .from("authorizations")
      .select("id, patient_insurance!inner(patient_id)")
      .eq("patient_insurance.patient_id", patientId)
      .eq("status", "ativa")
      .gte("valid_to", today)
      .limit(1),
    supabase.from("evaluation_offers").select("id").eq("patient_id", patientId).eq("offer_kind", "avaliacao").in("status", [...OPEN_OFFER_STATUSES]).limit(1),
    supabase.from("appointments").select("status").eq("patient_id", patientId).eq("is_evaluation", true),
    supabase.from("guardians").select("phone").eq("patient_id", patientId),
  ]);

  if (isEvaluationAlreadyDone(patientRes.data, ((evalRes.data ?? []) as { status: string }[]).map((a) => a.status))) return { pending: false, reason: "ja_avaliado" };
  if ((openOfferRes.data ?? []).length > 0) return { pending: false, reason: "oferta_aberta" };
  if ((guideRes.data ?? []).length === 0) return { pending: false, reason: "sem_guia" };
  if (!((guardiansRes.data ?? []) as { phone: string | null }[]).some((g) => g.phone?.trim())) return { pending: false, reason: "sem_telefone" };
  return { pending: true };
}
