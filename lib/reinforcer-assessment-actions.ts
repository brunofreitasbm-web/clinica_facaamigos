"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { normalizeReinforcerItems } from "@/lib/reinforcer-assessments";
import type { ActionResult } from "@/lib/action-result";

export async function saveReinforcerAssessment(
  patientId: string,
  clinicId: string,
  formData: FormData,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada — faça login de novo." };

  let rawItems: unknown;
  try {
    rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return { success: false, error: "Dados do checklist de reforçadores inválidos." };
  }

  const items = normalizeReinforcerItems(rawItems);
  if (items.length === 0) {
    return { success: false, error: "Informe pelo menos um item oferecido antes de salvar." };
  }

  const notes = String(formData.get("notes") ?? "").trim() || null;

  const { error } = await supabase.from("reinforcer_assessments").insert({
    clinic_id: clinicId,
    patient_id: patientId,
    assessed_by: user.id,
    items,
    notes,
  });

  if (error) {
    return {
      success: false,
      error: "Não foi possível salvar a avaliação de reforçadores. Verifique sua permissão e tente novamente.",
    };
  }

  revalidatePath(`/terapeuta/paciente/${patientId}/avaliacao`);
  return { success: true };
}
