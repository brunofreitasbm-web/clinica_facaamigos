"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { listNpsRetroEligible, sendNpsRetroativo, type NpsRetroPreview, type NpsRetroSendResult } from "@/lib/nps-retroativo";

type Fail = { ok: false; error: string };

/** Prévia do disparo: quem recebe, quem fica de fora e se o envio está liberado. */
export async function previewNpsRetroativo(): Promise<({ ok: true } & NpsRetroPreview) | Fail> {
  const gate = await requireStaff(["gestor"]);
  if (!gate.ok) return { ok: false, error: gate.error };
  try {
    return { ok: true, ...(await listNpsRetroEligible()) };
  } catch (e) {
    console.error("[NPS Retroativo Preview Error]:", e);
    return { ok: false, error: "Não foi possível carregar a lista. Tente de novo." };
  }
}

/** Envia um lote (a tela chama em lotes pequenos, para mostrar o progresso). */
export async function sendNpsRetroativoBatch(patientIds: string[]): Promise<({ ok: true } & NpsRetroSendResult) | Fail> {
  const gate = await requireStaff(["gestor"]);
  if (!gate.ok) return { ok: false, error: gate.error };
  const ids = Array.from(new Set(patientIds)).slice(0, 20);
  if (ids.length === 0) return { ok: false, error: "Marque ao menos uma família." };
  try {
    const result = await sendNpsRetroativo(ids);
    revalidatePath("/gestor/nps");
    return { ok: true, ...result };
  } catch (e) {
    console.error("[NPS Retroativo Send Error]:", e);
    return { ok: false, error: "O envio foi interrompido. Abra a lista de novo para ver o que falta." };
  }
}

/**
 * Fechamento de loop (close-the-loop) para alertas de detratores:
 * envia mensagem direta para a família no canal do portal e atualiza o status do alerta.
 */
export async function replyToNpsDetractor(
  surveyId: string,
  body: string,
  markResolved: boolean,
): Promise<{ ok: true; nextStatus: "em_atendimento" | "resolvido" } | Fail> {
  const gate = await requireStaff(["gestor", "supervisor"]);
  if (!gate.ok) return { ok: false, error: gate.error };

  const trimmed = body.trim();
  if (trimmed.length < 5) {
    return { ok: false, error: "Escreva uma mensagem de retorno (mínimo 5 caracteres)." };
  }
  if (trimmed.length > 2000) {
    return { ok: false, error: "Mensagem muito longa (máximo 2000 caracteres)." };
  }

  const supabase = await createClient();
  const { data: survey } = await (supabase as any)
    .from("nps_surveys")
    .select("id, patient_id, guardian_id")
    .eq("id", surveyId)
    .maybeSingle();

  if (!survey?.patient_id) {
    return { ok: false, error: "Pesquisa não encontrada ou sem acesso." };
  }

  const now = new Date().toISOString();
  const { error: msgError } = await (supabase as any).from("messages").insert({
    patient_id: survey.patient_id,
    guardian_id: survey.guardian_id ?? null,
    sender_type: "agent",
    channel: "portal",
    direction: "outbound",
    body: trimmed,
    sent_at: now,
  });

  if (msgError) {
    return { ok: false, error: "Não foi possível enviar a mensagem ao portal da família." };
  }

  const nextStatus: "em_atendimento" | "resolvido" = markResolved ? "resolvido" : "em_atendimento";
  const { error: updError } = await (supabase as any)
    .from("nps_surveys")
    .update({
      alert_status: nextStatus,
      ...(markResolved ? { resolved_at: now } : {}),
    })
    .eq("id", surveyId);

  if (updError) {
    return { ok: false, error: "Mensagem enviada, mas não foi possível atualizar o status do alerta." };
  }

  revalidatePath("/gestor/nps");
  revalidatePath("/familia");
  return { ok: true, nextStatus };
}
