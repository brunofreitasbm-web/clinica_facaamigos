"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getReadyForDevolutiva } from "@/lib/playground/ready-for-devolutiva";
import { completePatientEvaluationsAction } from "./avaliacao-conclusao-actions";

export type ReadyBatchResult =
  | { success: true; total: number; sent: number; failed: { name: string; reason: string }[] }
  | { success: false; error: string };

/**
 * "OK para todas": o avaliador confirma, de uma vez, as crianças que já fizeram
 * 5 avaliações no Playground. A lista é refeita aqui no servidor (não confia no
 * que veio da tela) e cada criança passa pelo mesmo OK individual, que grava
 * quem deu o OK e quando e dispara a oferta de horários da devolutiva.
 */
export async function approveAllReadyForDevolutivaAction(): Promise<ReadyBatchResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login novamente." };

  const { data: profile } = await supabase.from("profiles").select("role, is_evaluator").eq("id", user.id).maybeSingle();
  const allowed =
    profile?.role === "supervisor" || profile?.role === "gestor" || (profile?.role === "terapeuta" && profile.is_evaluator === true);
  if (!allowed) return { success: false, error: "Apenas o terapeuta avaliador pode dar o OK." };

  const ready = await getReadyForDevolutiva(createAdminClient());
  const failed: { name: string; reason: string }[] = [];
  let sent = 0;

  // Em sequência: cada OK dispara um WhatsApp e reserva horários; em paralelo
  // duas crianças da mesma família poderiam disputar o mesmo horário.
  for (const child of ready) {
    const res = await completePatientEvaluationsAction(child.patientId);
    if (!res.success) failed.push({ name: child.patientName, reason: res.error });
    else if (res.offerStatus === "sent" || res.offerStatus === "duplicate" || res.offerStatus === "already_evaluated") sent += 1;
    else failed.push({ name: child.patientName, reason: res.message });
  }

  revalidatePath("/terapeuta");
  return { success: true, total: ready.length, sent, failed };
}
