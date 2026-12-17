"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { startEvaluationOffer } from "@/lib/evaluation-offer";
import { isEvaluationOfferPending } from "@/lib/evaluation-offer-pending";

/** "Enviar horários da 1ª avaliação" direto da ficha (paciente sem rascunho nem conversa de chat). */
export async function sendEvaluationOfferFromPatient(
  patientId: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const check = await isEvaluationOfferPending(supabase, patientId);
  if (!check.pending) {
    const msg: Record<string, string> = {
      sem_guia: "Este paciente não tem guia ativa. Anexe a guia antes de enviar os horários.",
      sem_telefone: "Responsável sem telefone. Cadastre o telefone antes de enviar os horários.",
      oferta_aberta: "Os horários já foram enviados para este paciente.",
      ja_avaliado: "Este paciente já tem a 1ª avaliação marcada ou realizada.",
    };
    return { success: false, error: msg[check.reason ?? "sem_guia"] };
  }

  const { data: draft } = await supabase
    .from("registration_drafts")
    .select("id")
    .eq("patient_id", patientId)
    .neq("status", "rejected")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const res = await startEvaluationOffer({ patientId, draftId: draft?.id ?? null });
  if (res.status === "sent" || res.status === "duplicate") {
    revalidatePath(`/recepcao/pacientes/${patientId}`);
    return { success: true };
  }
  return { success: false, error: res.error };
}
