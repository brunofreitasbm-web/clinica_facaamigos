"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createInteressadoAction, type CreateInteressadoInput } from "../actions";
import { transferConversationMediaToPatientDocuments } from "./conversation-media-transfer";

/**
 * Cadastro rápido de interessado a partir de uma conversa de lead. Diferente
 * de cadastrar pela home da recepção, aqui a conversa é vinculada na hora —
 * o webhook só promoveria o lead na PRÓXIMA mensagem que o contato mandasse.
 * As mensagens já trocadas também ganham o patient_id, para aparecerem no
 * histórico do paciente, e todos os PDFs/imagens enviados são copiados para o prontuário.
 */
export async function registerLeadAsInteressado(conversationId: string, input: CreateInteressadoInput) {
  const result = await createInteressadoAction(input);
  if (!result.success || !result.patientId) {
    return { success: false as const, error: result.error ?? "Falha ao cadastrar interessado." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: guardian } = await supabase
    .from("guardians")
    .select("id, full_name")
    .eq("patient_id", result.patientId)
    .limit(1)
    .maybeSingle();

  const { error: linkError } = await supabase
    .from("twilio_conversations")
    .update({
      patient_id: result.patientId,
      guardian_id: guardian?.id ?? null,
      kind: "patient",
      contact_name: input.guardianName.trim() || null,
    })
    .eq("id", conversationId);

  if (linkError) {
    return {
      success: false as const,
      error: `Paciente cadastrado, mas a conversa não foi vinculada: ${linkError.message}`,
    };
  }

  await supabase
    .from("messages")
    .update({ patient_id: result.patientId, guardian_id: guardian?.id ?? null })
    .eq("conversation_id", conversationId)
    .is("patient_id", null);

  const media = await transferConversationMediaToPatientDocuments(conversationId, result.patientId, user?.id ?? null);

  revalidatePath("/recepcao/atendimento");
  revalidatePath(`/recepcao/pacientes/${result.patientId}`);
  return {
    success: true as const,
    patientId: result.patientId,
    guardianId: guardian?.id ?? null,
    patientName: input.fullName.trim(),
    guardianName: guardian?.full_name ?? null,
    documentsTransferred: media.transferred,
    warning:
      result.error ??
      (media.failed > 0
        ? `${media.failed} arquivo(s) da conversa não foram anexados ao prontuário — envie-os pela ficha do paciente.`
        : null),
  };
}
