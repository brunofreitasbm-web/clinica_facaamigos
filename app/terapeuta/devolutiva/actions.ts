"use server";

import { revalidatePath } from "next/cache";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ActionResult } from "@/lib/action-result";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff, STAFF_FORBIDDEN_ERROR } from "@/lib/require-staff";
import { describeAvailability, normalizeAvailability } from "@/lib/devolutiva-availability-pure";
import { DEVOLUTIVA_CHECKLIST, validateDevolutivaChecklist } from "@/lib/devolutiva-checklist-pure";

/**
 * Devolutiva da avaliação: o terapeuta avaliador (ou a supervisão) registra que
 * entregou o relatório e a disponibilidade da família. Grava a reunião de
 * devolutiva (o trigger de `meetings` conclui a etapa do checklist), guarda a
 * disponibilidade e cria o rascunho do PTS. Usa o client admin porque o avaliador
 * não tem acesso ao PTS: o portão é este, conferido no servidor.
 */
export async function saveDevolutiva(patientId: string, days: string[], shifts: string[], checklist: string[]): Promise<ActionResult> {
  const staff = await requireStaff(["terapeuta", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  if (staff.role === "terapeuta") {
    const { data: me } = await admin.from("profiles").select("is_evaluator").eq("id", staff.userId).maybeSingle();
    if (!me?.is_evaluator) return { success: false, error: STAFF_FORBIDDEN_ERROR };
  }

  const parsed = normalizeAvailability(days, shifts);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const checked = validateDevolutivaChecklist(Array.isArray(checklist) ? checklist : []);
  if (!checked.ok) return { success: false, error: checked.error };
  if (!patientId) return { success: false, error: "Paciente não encontrado. Volte à lista e abra de novo." };

  const [{ data: patient }, { data: series }, { data: existing }] = await Promise.all([
    admin.from("patients").select("id, clinic_id, evaluated_at").eq("id", patientId).maybeSingle(),
    admin.from("playground_series").select("id").eq("patient_id", patientId).eq("status", "concluida").limit(1),
    admin.from("family_availability").select("patient_id").eq("patient_id", patientId).maybeSingle(),
  ]);
  if (!patient || patient.clinic_id !== DEV_CLINIC_ID) {
    return { success: false, error: "Paciente não encontrado. Volte à lista e abra de novo." };
  }
  if (!series || series.length === 0) {
    return { success: false, error: "A avaliação ainda não foi concluída. Conclua a avaliação para registrar a devolutiva." };
  }
  if (existing) return { success: false, error: "A devolutiva desta criança já foi registrada." };

  const { data: meeting, error: meetingError } = await admin
    .from("meetings")
    .insert({
      patient_id: patientId,
      kind: "devolutiva",
      conducted_by: staff.userId,
      family_present: true,
      minutes: `Devolutiva da avaliação: relatório entregue à família. Checklist concluído: ${DEVOLUTIVA_CHECKLIST.map((i) => i.label).join("; ")}. Disponibilidade informada: ${describeAvailability(parsed.value)}.`,
    })
    .select("id")
    .single();
  if (meetingError || !meeting) {
    return { success: false, error: "Não foi possível registrar a devolutiva. Tente salvar de novo." };
  }

  const { error: availError } = await admin.from("family_availability").insert({
    patient_id: patientId,
    clinic_id: patient.clinic_id,
    days: parsed.value.days,
    shifts: parsed.value.shifts,
    collected_by: staff.userId,
    meeting_id: meeting.id,
  });
  if (availError) {
    await admin.from("meetings").delete().eq("id", meeting.id);
    return { success: false, error: "Não foi possível guardar a disponibilidade. Tente salvar de novo." };
  }

  // A devolutiva só existe depois da avaliação concluída: o PTS exige essa data.
  if (!patient.evaluated_at) {
    await admin.from("patients").update({ evaluated_at: new Date().toISOString() }).eq("id", patientId);
  }

  // Rascunho do PTS já com a disponibilidade (a trava vem da tabela family_availability).
  const { data: lastPlan } = await admin
    .from("treatment_plans")
    .select("id, version, status")
    .eq("patient_id", patientId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!lastPlan || lastPlan.status !== "rascunho") {
    await admin.from("treatment_plans").insert({
      patient_id: patientId,
      version: (lastPlan?.version ?? 0) + 1,
      previous_plan_id: lastPlan?.id ?? null,
    });
  }

  revalidatePath("/terapeuta");
  revalidatePath("/supervisao");
  return { success: true };
}

/** Supervisão destrava a disponibilidade da família no PTS (a família mudou de rotina). Motivo obrigatório. */
export async function unlockFamilyAvailability(patientId: string, reason: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const motivo = reason.trim();
  if (motivo.length < 5) return { success: false, error: "Conte o motivo em poucas palavras para destravar." };

  const { data, error } = await createAdminClient()
    .from("family_availability")
    .update({ unlocked_by: staff.userId, unlocked_at: new Date().toISOString(), unlock_reason: motivo })
    .eq("patient_id", patientId)
    .is("unlocked_at", null)
    .select("patient_id");
  if (error || !data || data.length === 0) {
    return { success: false, error: "Não foi possível destravar. Recarregue a página e tente de novo." };
  }
  revalidatePath("/supervisao/planos/novo");
  return { success: true };
}
