"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { canConductFirstAssessment } from "@/lib/anamnese-access";
import type { ActionResult } from "@/lib/action-result";

/**
 * OK do terapeuta avaliador, na anamnese: a avaliação em ambiente
 * naturalístico é cabível para esta criança (deliberação de 17/12/2026).
 * Só com essa marcação a criança aparece para a Supervisão agendar.
 *
 * A marcação é do avaliador: supervisor e gestor não marcam por aqui.
 * Desmarcar ainda não foi decidido, então a ação só marca, e uma marcação
 * já feita mantém quem marcou e quando.
 */
export async function markNaturalisticEligibleAction(patientId: string): Promise<ActionResult> {
  if (!patientId) return { success: false, error: "Paciente inválido." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Entre de novo." };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "terapeuta" || !(await canConductFirstAssessment(supabase, user.id, patientId))) {
    return { success: false, error: "Só o terapeuta avaliador desta criança pode fazer esta marcação." };
  }

  const { error } = await createAdminClient()
    .from("patients")
    .update({ naturalistic_eligible_at: new Date().toISOString(), naturalistic_eligible_by: user.id })
    .eq("id", patientId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .is("naturalistic_eligible_at", null);
  if (error) return { success: false, error: "Não foi possível salvar a marcação. Tente de novo." };

  revalidatePath(`/terapeuta/paciente/${patientId}/anamnese`);
  revalidatePath("/supervisao/playground");
  return { success: true };
}
