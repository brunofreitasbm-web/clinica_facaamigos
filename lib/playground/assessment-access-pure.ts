/**
 * Quem enxerga a aba "Avaliação playground" do Prontuário: gestor e supervisor
 * sempre; terapeuta só quando é avaliador (`profiles.is_evaluator`). A lista
 * mostra todas as crianças, então não depende de vínculo com o paciente.
 */
export function canViewPlaygroundAssessmentsByProfile(
  profile: { role: string | null; is_evaluator: boolean | null } | null | undefined,
): boolean {
  if (!profile) return false;
  if (profile.role === "gestor" || profile.role === "supervisor") return true;
  return profile.role === "terapeuta" && profile.is_evaluator === true;
}
