"use server";

import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { logRecordAccess } from "@/lib/record-access-log";
import { setPatientArchived } from "./[id]/gestao/actions";

/**
 * Registra o primeiro retorno humano ao interessado (§9.1/§10.1 first_response_min).
 * Idempotente: só grava na primeira chamada (coalesce), pra não sobrescrever
 * o timestamp real caso alguém clique de novo.
 */
export async function registerFirstContact(
  patientId: string,
): Promise<{ success: boolean; error?: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();

  const { data: patient, error: fetchError } = await supabase
    .from("patients")
    .select("first_contact_at")
    .eq("id", patientId)
    .maybeSingle();

  if (fetchError || !patient) {
    return { success: false, error: "Paciente não encontrado." };
  }
  if (patient.first_contact_at) {
    return { success: true };
  }

  const { data: updated, error } = await supabase
    .from("patients")
    .update({ first_contact_at: new Date().toISOString() })
    .eq("id", patientId)
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    return { success: false, error: "Não foi possível registrar o retorno. Tente de novo." };
  }

  revalidatePath("/recepcao");
  revalidatePath("/recepcao/pacientes/pendencias");
  revalidatePath(`/recepcao/pacientes/${patientId}`);
  return { success: true };
}

/**
 * Inativar = status "arquivado" (único valor aceito pelo banco; "inativo" viola
 * patients_status_check). Recepção, supervisão e gestão podem; reativar volta
 * ao status anterior (setPatientArchived).
 */
export async function inactivatePatient(
  patientId: string,
): Promise<{ success: boolean; error?: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const res = await setPatientArchived(patientId, true);
  if (!res.success) return { success: false, error: res.error ?? "Não foi possível inativar o paciente." };
  revalidatePath("/recepcao/pacientes");
  revalidatePath("/supervisao/prontuario-unificado");
  return { success: true };
}

/**
 * Exclui o cadastro do paciente (exclusivo para gestores).
 *
 * A exclusão é a função `delete_patient_safely` (migration 20260921070000): o
 * delete direto na tabela nunca funcionou — `patients` não tem policy de DELETE,
 * então o RLS apagava 0 linhas sem erro e a tela dizia "sucesso" com o paciente
 * ainda lá. A função também recusa quem tem histórico assistencial/financeiro
 * (a saída é Inativar) e devolve os arquivos do Storage para removermos aqui.
 */
export async function deletePatient(
  patientId: string,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data: callerProfile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (callerProfile?.role !== "gestor") {
    return { success: false, error: "Apenas gestores podem excluir o cadastro de um paciente." };
  }

  // A função ainda não consta em lib/database.types.ts (defasado): rpc solto.
  const { data, error } = await (supabase as unknown as SupabaseClient).rpc("delete_patient_safely", {
    p_patient_id: patientId,
  });
  const result = data as { success?: boolean; error?: string; storage_paths?: string[] } | null;

  if (error || !result?.success) {
    return {
      success: false,
      error: result?.error ?? "Não foi possível excluir o paciente. Tente novamente ou use \"Inativar\".",
    };
  }

  // O cadastro já foi removido; arquivo que sobrar no bucket é só espaço, então
  // uma falha aqui não desfaz nem esconde a exclusão.
  const paths = result.storage_paths ?? [];
  if (paths.length > 0) {
    try {
      const { error: removeError } = await createAdminClient().storage.from(CLINIC_DOCUMENTS_BUCKET).remove(paths);
      if (removeError) console.error("[deletePatient] Falha ao remover arquivos do Storage:", removeError.message);
    } catch (err) {
      console.error("[deletePatient] Exceção ao remover arquivos do Storage:", err);
    }
  }

  revalidatePath("/recepcao");
  revalidatePath("/recepcao/pacientes");
  revalidatePath("/recepcao/pacientes/pendencias");
  revalidatePath("/gestor/cadastros/pacientes");
  revalidatePath("/supervisao");
  return { success: true };
}

/** Revela o CPF completo de um paciente (LGPD): cada revelação fica em record_access_log. */
export async function revealPatientCpfAction(
  patientId: string,
): Promise<{ success: true; cpf: string | null } | { success: false; error: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data, error } = await supabase.from("patients").select("cpf").eq("id", patientId).maybeSingle();
  if (error || !data) return { success: false, error: "Não foi possível carregar o CPF." };

  await logRecordAccess(supabase, patientId, "Revelou CPF completo na lista de pacientes");
  return { success: true, cpf: data.cpf };
}
