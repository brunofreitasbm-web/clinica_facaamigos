"use server";

import { SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

type ActionResult = { success: true } | { success: false; error: string };

/**
 * `messages` (PRD §7) não tem uma coluna "resolvido" própria — só
 * `read_at`. Para o "chamado" da família (mensagem `inbound`), tratamos
 * `read_at` preenchido como "a coordenação já tratou isso": ou respondeu
 * (ver `sendReply` abaixo, que marca a original como lida ao responder), ou
 * marcou como resolvido sem precisar responder por escrito (ex.: resolveu
 * por telefone). Essa reinterpretação de `read_at` — pensada originalmente
 * pra "a família leu a mensagem enviada" — é a simplificação deliberada
 * desta tela.
 */
export async function resolveMessage(messageId: string): Promise<ActionResult> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("id", messageId)
    .eq("direction", "inbound");

  if (error) return { success: false, error: "Não foi possível marcar como resolvido." };

  revalidatePath("/supervisao");
  return { success: true };
}

/**
 * Responde um chamado do portal: insere uma nova linha `outbound` em
 * `messages` (mesmo paciente/responsável do chamado original) e marca o
 * chamado original como resolvido (`read_at`). Não há WhatsApp/e-mail de
 * fato integrado (PRD §9.10 é Fase 1) — a mensagem fica só registrada no
 * banco, visível no portal da família na próxima carga.
 */
export async function sendReply(
  originalMessageId: string,
  patientId: string,
  guardianId: string | null,
  body: string,
): Promise<ActionResult> {
  const text = body.trim();
  if (!text) return { success: false, error: "Escreva uma resposta antes de enviar." };

  const supabase = await createClient();

  const { error: insertError } = await supabase.from("messages").insert({
    patient_id: patientId,
    guardian_id: guardianId,
    sender_type: "agent",
    channel: "portal",
    direction: "outbound",
    body: text,
    sent_at: new Date().toISOString(),
  });

  if (insertError) return { success: false, error: "Não foi possível enviar a resposta." };

  await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("id", originalMessageId)
    .eq("direction", "inbound");

  revalidatePath("/supervisao");
  revalidatePath("/familia");
  return { success: true };
}

/**
 * Marca ciência / resolve notificação de ausência pelo supervisor
 */
export async function resolveAbsenceReport(reportId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { success: false, error: "Sessão expirada." };

  const { error } = await supabase
    .from("absence_reports")
    .update({
      status: "aprovado",
      resolved_at: new Date().toISOString(),
      resolved_by: user.id,
    })
    .eq("id", reportId);

  if (error) return { success: false, error: "Não foi possível confirmar ciência da ausência." };

  revalidatePath("/supervisao");
  revalidatePath("/familia");
  return { success: true };
}

/**
 * Gera link assinado temporário para visualizar atestado/comprovante de ausência
 */
export async function getAbsenceAttachmentUrl(
  storagePath: string,
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  if (!storagePath || storagePath.includes("..")) return { success: false, error: "Caminho do arquivo inválido." };

  // Usa service_role (sem RLS): só equipe pode pedir link de atestado.
  const { requireStaff } = await import("@/lib/require-staff");
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };

  const { createAdminClient } = await import("@/lib/supabase/admin");
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { success: false, error: "Chave de serviço do Supabase não configurada." };
  }

  const { data: signed, error: signedError } = await admin.storage
    .from("absence-attachments")
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);

  if (signedError || !signed) {
    return { success: false, error: "Não foi possível gerar link do comprovante." };
  }

  return { success: true, url: signed.signedUrl };
}

export async function updateAlertStatus(
  npsSurveyId: string,
  status: "ok" | "pending_contact" | "em_atendimento" | "resolvido",
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("nps_surveys")
    .update({
      alert_status: status,
      alert_updated_by: user?.id ?? null,
      alert_updated_at: new Date().toISOString(),
    })
    .eq("id", npsSurveyId);

  if (error) return { success: false, error: error.message };
  revalidatePath("/supervisao");
  revalidatePath("/gestor/nps");
  return { success: true };
}
