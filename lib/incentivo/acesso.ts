// Só servidor. O Incentivo só existe para quem o gestor escolheu numa função ou num paciente.
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Supabase } from "./dados";

/**
 * Participa quem ocupa uma função ativa, responde por um paciente marcado ou já tem lançamento (para não
 * perder o histórico ao sair). Usa a chave de serviço porque o terapeuta não lê a configuração (RLS):
 * `profileId` tem de ser o do usuário da sessão, e só sai daqui um sim ou não. Na dúvida, não.
 */
export const participaDoIncentivo = cache(async (profileId: string): Promise<boolean> => {
  try {
    const admin = createAdminClient() as unknown as Supabase;
    const respostas = await Promise.all([
      admin.from("incentive_role_members").select("id, incentive_roles!inner(active)")
        .eq("profile_id", profileId).eq("active", true).eq("incentive_roles.active", true).limit(1),
      admin.from("incentive_enrollment_people").select("enrollment_id, incentive_enrollments!inner(ends_on)")
        .eq("profile_id", profileId).is("incentive_enrollments.ends_on", null).limit(1),
      admin.from("incentive_entries").select("id").eq("profile_id", profileId).limit(1),
    ]);
    return respostas.some((r) => (r.data?.length ?? 0) > 0);
  } catch {
    return false;
  }
});
