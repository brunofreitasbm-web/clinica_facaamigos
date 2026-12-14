import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Busca a autorização de convênio ativa (status='ativa') do paciente, se
 * houver. Usada tanto na primeira sessão da grade (`activatePatient`) quanto
 * em qualquer sessão criada depois pela agenda (`createAppointment`) — a
 * FK ambígua obriga a sintaxe `patient_insurance!inner(patient_id)`.
 *
 * `procedureCode` (opcional) restringe a busca à guia daquele procedimento/
 * disciplina — um paciente em fono e em TO precisa de uma guia por
 * disciplina, e sessão de uma não pode consumir o saldo da outra. Quando
 * informado, tenta achar uma autorização com `procedure_code` igual; se não
 * achar nenhuma (paciente ainda de disciplina única, ou guia cadastrada com
 * outro código), cai de volta pra "qualquer uma ativa" — mantém o
 * comportamento anterior pra não quebrar paciente já cadastrado.
 */
export async function getActiveAuthorizationId(
  admin: SupabaseClient<Database>,
  patientId: string,
  procedureCode?: string | null,
): Promise<string | null> {
  if (procedureCode) {
    const { data: matched } = await admin
      .from("authorizations")
      .select("id, patient_insurance!inner(patient_id)")
      .eq("patient_insurance.patient_id", patientId)
      .eq("status", "ativa")
      .eq("procedure_code", procedureCode)
      .limit(1)
      .maybeSingle();

    if (matched?.id) return matched.id;
  }

  const { data: authorization } = await admin
    .from("authorizations")
    .select("id, patient_insurance!inner(patient_id)")
    .eq("patient_insurance.patient_id", patientId)
    .eq("status", "ativa")
    .limit(1)
    .maybeSingle();

  return authorization?.id ?? null;
}

/**
 * Busca uma guia ativa de Psicologia, vigente na data (`YYYY-MM-DD`) e com
 * saldo restante (`sessions_used < sessions_authorized`), para consumo na
 * sessão de devolutiva. Nunca lança erro nem bloqueia quando não há guia.
 */
export async function findValidPsychologyAuthorizationId(
  admin: SupabaseClient<Database>,
  patientId: string,
  sessionDate: string,
): Promise<string | null> {
  try {
    const [{ data: psyTypes }, { data: auths }] = await Promise.all([
      admin
        .from("appointment_types")
        .select("procedure_code, name")
        .or("name.ilike.%psicolog%,name.ilike.%psicoterap%"),
      admin
        .from("authorizations")
        .select("id, procedure_code, sessions_used, sessions_authorized, valid_from, valid_to, patient_insurance!inner(patient_id)")
        .eq("patient_insurance.patient_id", patientId)
        .eq("status", "ativa")
        .lte("valid_from", sessionDate)
        .gte("valid_to", sessionDate)
        .order("valid_to", { ascending: true }),
    ]);

    const psyCodes = new Set(
      (psyTypes ?? [])
        .map((t) => (t.procedure_code ?? "").trim().toLowerCase())
        .filter(Boolean),
    );

    for (const a of auths ?? []) {
      const used = a.sessions_used ?? 0;
      const authorized = a.sessions_authorized ?? 0;
      if (used >= authorized) continue;
      const code = (a.procedure_code ?? "").trim().toLowerCase();
      if (psyCodes.has(code) || code.includes("psico")) {
        return a.id;
      }
    }
    return null;
  } catch {
    return null;
  }
}
