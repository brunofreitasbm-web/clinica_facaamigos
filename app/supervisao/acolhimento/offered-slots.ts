import { createAdminClient } from "@/lib/supabase/admin";
import { computeEvaluationOfferSlots } from "@/lib/evaluation-offer-slots";
import { computeAbaTrainingSlots } from "@/lib/aba-training-slots";

/**
 * O que a família vai escolher no WhatsApp: a sessão de avaliação de 50min
 * (padrão histórico) ou um bloco de 2h de Treino ABA numa turma. O Treino
 * ABA não cabe no cálculo de horário livre de sala+terapeuta — ele é encaixe
 * em turma fixa (8/10/14/16h) — então a lista de opções vem de outra fonte,
 * mas o resto do fluxo (bot, escolha por número, aprovação do supervisor) é
 * o mesmo.
 */
export type IntakeOfferKind = "avaliacao" | "treino_aba";

export type OfferedSlotRow = {
  index: number;
  label: string;
  starts_at: string;
  ends_at: string;
  therapist_id: string;
  room_id: string;
  aba_class_id?: string | null;
};

/**
 * Monta a lista de opções que vai pro WhatsApp, no formato que
 * `setIntakeAwaitingSlot`/`processIntakeBotStep` esperam. Devolve lista
 * vazia quando não há vaga — quem chama decide a mensagem de erro.
 */
export async function buildOfferedSlots(
  admin: ReturnType<typeof createAdminClient>,
  params: { kind: IntakeOfferKind; clinicId: string; therapistId: string; roomId: string },
): Promise<OfferedSlotRow[]> {
  if (params.kind === "treino_aba") {
    const { data: treinoType } = await admin
      .from("appointment_types")
      .select("duration_minutes")
      .eq("clinic_id", params.clinicId)
      .eq("aba_role", "treino")
      .eq("active", true)
      .maybeSingle();

    const slots = await computeAbaTrainingSlots(admin, {
      clinicId: params.clinicId,
      durationMinutes: treinoType?.duration_minutes ?? 120,
      limit: 3,
      maxPerDay: 1,
    });

    return slots.map((s, index) => ({
      index: index + 1,
      label: `${s.label} · bloco de 2h em ${s.roomName}`,
      starts_at: s.startsAtIso,
      ends_at: s.endsAtIso,
      therapist_id: params.therapistId,
      room_id: s.roomId,
      aba_class_id: s.classId,
    }));
  }

  // 1ª avaliação: avaliador e sala saem do sistema (mesma regra de preenchimento
  // de turno da oferta automática), não de escolha da Supervisão.
  const slots = await computeEvaluationOfferSlots(admin, params.clinicId);
  return slots.map((s) => ({
    index: s.index,
    label: s.label,
    starts_at: s.starts_at,
    ends_at: s.ends_at,
    therapist_id: s.therapist_id,
    room_id: s.room_id,
  }));
}
