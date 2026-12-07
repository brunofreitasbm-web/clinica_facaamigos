import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * LGPD (§11 do PRD): toda leitura de prontuário de paciente (dado sensível
 * de menor) precisa ficar registrada, separado do `audit_log` de escrita.
 * Best-effort: nunca deve derrubar a página por causa de log — usuário demo
 * (sem `auth.uid()`) ou falha de RLS apenas pulam o registro silenciosamente
 * aqui, mas o erro real (se houver) não é a causa de a página não carregar.
 */
export async function logRecordAccess(
  supabase: SupabaseClient<Database>,
  patientId: string,
  reason: string,
  // Quem já chamou getUser() passa o id para não repetir a ida ao Auth.
  knownUserId?: string,
): Promise<void> {
  const userId = knownUserId ?? (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return;

  await supabase.from("record_access_log").insert({
    patient_id: patientId,
    accessed_by: userId,
    reason,
  });
}
