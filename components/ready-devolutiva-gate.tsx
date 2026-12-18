import { getSessionProfile } from "@/lib/session-profile";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getReadyForDevolutiva } from "@/lib/playground/ready-for-devolutiva";
import { canSeeReadyDevolutivaBalloon } from "@/lib/playground/ready-for-devolutiva-pure";
import { ReadyDevolutivaBalloon } from "@/components/ready-devolutiva-balloon";

/**
 * Balão das crianças com 5 avaliações aguardando o OK da devolutiva.
 * Aparece para o terapeuta avaliador, a supervisão e o gestor, em qualquer tela
 * do módulo. Usar dentro de <Suspense>: não atrasa a página.
 */
export async function ReadyDevolutivaGate() {
  const { user, profile } = await getSessionProfile();
  if (!user || !profile) return null;
  let isEvaluator = false;
  if (profile.role === "terapeuta") {
    const supabase = await createClient();
    const { data } = await supabase.from("profiles").select("is_evaluator").eq("id", user.id).maybeSingle();
    isEvaluator = data?.is_evaluator === true;
  }
  if (!canSeeReadyDevolutivaBalloon(profile.role, isEvaluator)) return null;
  const ready = await getReadyForDevolutiva(createAdminClient());
  return <ReadyDevolutivaBalloon items={ready} />;
}
