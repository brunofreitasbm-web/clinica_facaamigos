import type { createClient } from "@/lib/supabase/server";

export type FamilyHealthAlert = {
  id: string;
  full_name: string;
  medication: string | null;
  allergies: string | null;
  family_health_review_at: string;
};

/** Alergia ou medicação mudada pela família e ainda não conferida. Falha aqui não derruba a home. */
export async function loadFamilyHealthAlerts(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<FamilyHealthAlert[]> {
  // family_health_review_at ainda não está em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("patients")
    .select("id, full_name, medication, allergies, family_health_review_at")
    .not("family_health_review_at", "is", null)
    .order("family_health_review_at")
    .limit(10);
  if (error) console.error("[recepcao] falha ao buscar avisos de saúde da família:", error.message);
  return (data ?? []) as FamilyHealthAlert[];
}
