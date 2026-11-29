"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ATTENDANCE_MANUAL_OUTCOMES, type AttendanceManualOutcome } from "@/lib/conversation-attendance";

export async function toggleBotActive(conversationId: string, value: boolean) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("twilio_conversations")
    .update(
      value
        ? { is_bot_active: true, status: "open", escalation_reason: null }
        : { is_bot_active: false },
    )
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };
  revalidatePath("/recepcao/atendimento");
  return { success: true as const };
}

/**
 * "Assumir" a conversa: registra quem da equipe está cuidando dela (coluna
 * `assigned_to`, que existe desde a migration 20260906000010 mas nunca foi
 * usada) e tira o bot da frente, para ninguém responder em duplicidade.
 */
export async function assignConversation(conversationId: string, assign: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: "Sessão expirada." };

  const { error } = await supabase
    .from("twilio_conversations")
    .update(assign ? { assigned_to: user.id, is_bot_active: false } : { assigned_to: null })
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };
  revalidatePath("/recepcao/atendimento");
  return { success: true as const, assignedTo: assign ? user.id : null };
}

/**
 * Encerrar devolve a conversa ao bot e libera o responsável; se o contato
 * escrever de novo, o webhook (lib/twilio.ts) reabre sozinho.
 */
export async function setConversationClosed(
  conversationId: string,
  closed: boolean,
  outcome?: AttendanceManualOutcome,
  note?: string,
) {
  if (closed && (!outcome || !ATTENDANCE_MANUAL_OUTCOMES.includes(outcome))) {
    return { success: false as const, error: "Informe como o atendimento terminou." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("twilio_conversations")
    .update(
      closed
        ? { status: "closed", unread_count: 0, assigned_to: null, is_bot_active: true, escalation_reason: null }
        : { status: "open" },
    )
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };

  // Fecha o atendimento aberto (métrica de fechamento). Se o trigger de
  // agendamento já o fechou como 'agendado', não sobra linha aberta e o
  // update não faz nada.
  if (closed && outcome) {
    const { error: attendanceError } = await supabase
      .from("conversation_attendances")
      .update({
        closed_at: new Date().toISOString(),
        outcome,
        outcome_note: note?.trim() || null,
        closed_by: user?.id ?? null,
        closed_by_kind: "agent",
      })
      .eq("conversation_id", conversationId)
      .is("closed_at", null);
    if (attendanceError) {
      return {
        success: false as const,
        error: `Conversa encerrada, mas o desfecho não foi registrado: ${attendanceError.message}`,
      };
    }
  }

  revalidatePath("/recepcao/atendimento");
  return { success: true as const };
}

export async function updateConversationContactName(conversationId: string, name: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("twilio_conversations")
    .update({ contact_name: name.trim() || null })
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}

export async function saveConversationNote(conversationId: string, note: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("twilio_conversations")
    .update({ internal_note: note.trim() || null, internal_note_updated_at: new Date().toISOString() })
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}

export async function markConversationRead(conversationId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("twilio_conversations")
    .update({ unread_count: 0 })
    .eq("id", conversationId);

  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}
