"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";

export async function confirmFamilyHealth(patientId: string, seenAt: string): Promise<{ success: boolean; error?: string }> {
  const staff = await requireStaff(["recepcao", "supervisor", "gestor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  // Só limpa o aviso que a pessoa viu: uma mudança mais nova continua na lista.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await ((await createClient()) as any)
    .from("patients")
    .update({ family_health_review_at: null })
    .eq("id", patientId)
    .eq("family_health_review_at", seenAt);
  if (error) return { success: false, error: "Não foi possível marcar como conferido. Tente de novo." };
  revalidatePath("/recepcao");
  return { success: true };
}
