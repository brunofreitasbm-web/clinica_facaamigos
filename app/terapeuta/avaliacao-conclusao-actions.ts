"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { startDevolutivaOffer } from "@/lib/evaluation-offer";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = SupabaseClient<any>;

export type CompleteEvaluationsResult =
  | {
      success: true;
      offerStatus: "sent" | "duplicate" | "already_evaluated" | "no_phone" | "no_slots" | "busy" | "failed";
      message: string;
    }
  | { success: false; error: string };

/**
 * OK do terapeuta avaliador confirmando o término de todas as avaliações
 * (ambiente naturalístico ou clínica) de um paciente.
 * Grava `patients.evaluations_completed_at` e dispara automaticamente o
 * convite de agendamento de devolutiva via WhatsApp (2 opções a partir de D+3).
 */
export async function completePatientEvaluationsAction(patientId: string): Promise<CompleteEvaluationsResult> {
  if (!patientId) return { success: false, error: "Paciente inválido." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login novamente." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_evaluator")
    .eq("id", user.id)
    .maybeSingle();

  const allowed =
    profile?.role === "supervisor" ||
    profile?.role === "gestor" ||
    (profile?.role === "terapeuta" && profile.is_evaluator === true);
  if (!allowed) {
    return { success: false, error: "Apenas o terapeuta avaliador ou a supervisão pode finalizar as avaliações." };
  }

  const admin = createAdminClient() as unknown as Loose;
  const { data: patient } = await admin
    .from("patients")
    .select("id, full_name, evaluations_completed_at")
    .eq("id", patientId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();

  if (!patient) return { success: false, error: "Paciente não encontrado." };

  const nowIso = new Date().toISOString();
  if (!patient.evaluations_completed_at) {
    const { error: updateError } = await admin
      .from("patients")
      .update({
        evaluations_completed_at: nowIso,
        evaluations_completed_by: user.id,
      })
      .eq("id", patientId)
      .eq("clinic_id", DEV_CLINIC_ID);

    if (updateError) {
      return { success: false, error: "Não foi possível registrar a conclusão das avaliações. Tente novamente." };
    }
  }

  const offer = await startDevolutivaOffer({ patientId, clinicId: DEV_CLINIC_ID });

  revalidatePath("/terapeuta");
  revalidatePath("/supervisao");
  revalidatePath(`/terapeuta/paciente/${patientId}/anamnese`);

  if (offer.status === "sent") {
    return {
      success: true,
      offerStatus: "sent",
      message: "Avaliações concluídas! WhatsApp enviado à família para escolher a data da devolutiva.",
    };
  }
  if (offer.status === "duplicate") {
    return {
      success: true,
      offerStatus: "duplicate",
      message: "Avaliações concluídas! A oferta de devolutiva já foi enviada à família no WhatsApp.",
    };
  }
  if (offer.status === "already_evaluated") {
    return {
      success: true,
      offerStatus: "already_evaluated",
      message: "Avaliações concluídas! Este paciente já possui uma devolutiva agendada.",
    };
  }

  return {
    success: true,
    offerStatus: offer.status,
    message: `OK salvo, mas o WhatsApp não foi enviado (${offer.error}) Agende pela Agenda de Anamnese e Devolutiva.`,
  };
}
