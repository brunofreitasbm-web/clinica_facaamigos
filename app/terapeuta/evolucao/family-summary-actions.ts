"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { validateFamilySummaryInput } from "@/lib/family-session-summary-pure";
import type { ActionResult } from "@/lib/action-result";

export async function upsertFamilySessionSummary(
  appointmentId: string,
  payload: { mood: string; engagement: string; highlight: string },
): Promise<ActionResult> {
  const gate = await requireStaff(["terapeuta", "supervisor", "gestor"]);
  if (!gate.ok) return { success: false, error: gate.error };

  const validated = validateFamilySummaryInput(payload);
  if (!validated.ok) return { success: false, error: validated.error };

  const supabase = await createClient();
  const { data: appointment } = await supabase
    .from("appointments")
    .select("id, patient_id, status")
    .eq("id", appointmentId)
    .maybeSingle();

  if (!appointment) {
    return { success: false, error: "Sessão não encontrada." };
  }
  if (appointment.status !== "realizada") {
    return { success: false, error: "O resumo para a família só pode ser enviado após a sessão realizada." };
  }

  const now = new Date().toISOString();
  const { error } = await (supabase as any).from("family_session_summaries").upsert(
    {
      appointment_id: appointment.id,
      patient_id: appointment.patient_id,
      therapist_id: gate.userId,
      mood: validated.data.mood,
      engagement: validated.data.engagement,
      highlight: validated.data.highlight,
      updated_at: now,
    },
    { onConflict: "appointment_id" },
  );

  if (error) {
    return { success: false, error: "Não foi possível salvar o resumo para a família. Tente de novo." };
  }

  revalidatePath("/familia");
  revalidatePath(`/terapeuta/evolucao/${appointmentId}`);
  return { success: true };
}
