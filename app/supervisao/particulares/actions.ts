"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ActionResult } from "@/lib/action-result";

/** Dá (ou desfaz) a baixa de uma sessão realizada de paciente particular. */
export async function setSessionSettled(appointmentId: string, settled: boolean): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: appt } = await admin
    .from("appointments")
    .select("id, status, patients!inner(clinic_id, patient_insurance!inner(is_private))")
    .eq("id", appointmentId)
    .eq("patients.clinic_id", DEV_CLINIC_ID)
    .eq("patients.patient_insurance.is_private", true)
    .maybeSingle();
  if (!appt) return { success: false, error: "Sessão de paciente particular não encontrada. Recarregue a página." };
  if (appt.status !== "realizada") return { success: false, error: "Só dá para dar baixa em sessão realizada." };

  const { error } = await admin
    .from("appointments")
    .update(
      settled
        ? { private_settled_at: new Date().toISOString(), private_settled_by: staff.userId }
        : { private_settled_at: null, private_settled_by: null },
    )
    .eq("id", appointmentId);
  if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };

  revalidatePath("/supervisao/particulares");
  return { success: true };
}
