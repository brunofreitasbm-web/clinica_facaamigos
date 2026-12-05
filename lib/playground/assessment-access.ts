import type { Supa } from "@/lib/supa";
import { canViewPlaygroundAssessmentsByProfile } from "./assessment-access-pure";

/**
 * Guard de servidor da aba "Avaliação playground". Só quem passa daqui pode
 * ler as fichas de qualquer criança (a leitura usa o cliente admin, porque a
 * RLS limita o terapeuta a pacientes vinculados e o avaliador vê todos).
 */
export async function canViewPlaygroundAssessments(supabase: Supa, userId: string): Promise<boolean> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_evaluator, active")
    .eq("id", userId)
    .maybeSingle();
  if (!profile || profile.active === false) return false;
  return canViewPlaygroundAssessmentsByProfile(profile);
}
