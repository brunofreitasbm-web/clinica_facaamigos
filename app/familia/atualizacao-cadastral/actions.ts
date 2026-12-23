"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireGuardian } from "@/lib/require-guardian";
import { parseFamilyRegistration } from "@/lib/family-registration-pure";
import { saveFamilyRegistration } from "@/lib/family-registration";

export type SaveResult = { success: true } | { success: false; error: string; fields?: Record<string, string> };

export async function saveRegistration(patientId: string, formData: FormData): Promise<SaveResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const parsed = parseFamilyRegistration(Object.fromEntries(formData));
  if (!parsed.ok) return { success: false, error: "Confira os campos marcados.", fields: parsed.errors };

  // O vínculo responsável ↔ criança é conferido dentro da função do banco.
  const saved = await saveFamilyRegistration(await createClient(), patientId, parsed.data);
  if (saved === "consent") {
    return {
      success: false,
      error: "Para informar dados de saúde, marque a autorização.",
      fields: { health_consent: "Marque a autorização para salvar os dados de saúde." },
    };
  }
  if (saved === "error") return { success: false, error: "Não foi possível salvar. Tente de novo ou fale com a recepção." };

  revalidatePath("/familia");
  revalidatePath("/familia/atualizacao-cadastral");
  return { success: true };
}
