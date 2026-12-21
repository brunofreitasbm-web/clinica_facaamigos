// Só servidor. Descobre se o paciente é particular para decidir a duração da sessão.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isParticularCoverage } from "@/lib/session-duration-pure";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function isParticularPatient(supabase: SupabaseClient<any>, patientId: string): Promise<boolean> {
  const { data } = await supabase.from("patient_insurance").select("is_private, insurer_id").eq("patient_id", patientId);
  return isParticularCoverage(data ?? []);
}
