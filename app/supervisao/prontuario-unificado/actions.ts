"use server";

import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
/** Registra no LGPD access log (record_access_log) que este prontuário unificado foi aberto para o paciente — mesma trilha que alimenta /gestor/auditoria. */
export async function logProntuarioAccess(patientId: string): Promise<void> {
  // Sem papel de Supervisão/Gestão não grava trilha de acesso em nome de ninguém.
  const gate = await requireStaff(["supervisor"]);
  if (!gate.ok) return;
  const supabase = await createClient();
  await supabase.rpc("log_patient_access", { p_patient_id: patientId, p_reason: "prontuario" });
}
