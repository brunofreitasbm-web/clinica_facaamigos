"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { mergeDuplicatesOf } from "@/lib/patient-merge";
import { logRecordAccess } from "@/lib/record-access-log";

export async function createInteressado(
  formData: FormData,
): Promise<{ success: true; patientId: string } | { success: false; error: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const childName = String(formData.get("child_name") ?? "").trim();
  const guardianName = String(formData.get("guardian_name") ?? "").trim();
  const guardianPhone = String(formData.get("guardian_phone") ?? "").trim();
  const entrySource = String(formData.get("entry_source") ?? "").trim();
  const complaint = String(formData.get("complaint") ?? "").trim();
  const birthDate = String(formData.get("birth_date") ?? "");

  if (!childName || !guardianName || !guardianPhone || !birthDate) {
    return { success: false, error: "Nome da criança, responsável, telefone e data de nascimento são obrigatórios." };
  }

  const supabase = await createClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .insert({
      clinic_id: DEV_CLINIC_ID,
      full_name: childName,
      birth_date: birthDate,
      status: "interessado",
      entry_source: entrySource || null,
      complaint: complaint || null,
      // first_contact_at NÃO é gravado aqui de propósito: §10.1 mede
      // first_response_min = primeiro retorno humano − criação do interessado. Se
      // gravássemos no cadastro, a métrica seria sempre ~0 e o alerta "interessado
      // sem retorno > 15 min" (§9.1) nunca dispararia. Fica null até alguém
      // de fato retornar o contato via registerFirstContact().
    })
    .select("id")
    .single();

  if (patientError || !patient) {
    return { success: false, error: "Não foi possível salvar o paciente. Tente de novo." };
  }

  // is_financial/is_emergency_contact = true: único responsável cadastrado
  // no intake é o contato padrão até um segundo ser adicionado (mesma regra
  // do cadastro rápido em app/recepcao/actions.ts). Sem isso, a ficha do
  // paciente só oferece o seletor de contato de emergência quando já existem
  // 2+ responsáveis — o primeiro cadastro nunca tinha nenhum marcado.
  const { error: guardianError } = await supabase.from("guardians").insert({
    patient_id: patient.id,
    full_name: guardianName,
    phone: guardianPhone,
    is_financial: true,
    is_emergency_contact: true,
  });

  if (guardianError) {
    return { success: false, error: "Paciente salvo, mas houve erro ao salvar o responsável." };
  }

  // Mesma criança já cadastrada por outro caminho? Fica um só, no ponto mais avançado.
  return { success: true, patientId: await mergeDuplicatesOf(patient.id) };
}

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
 * Inativa o cadastro do paciente mudando o status para 'inativo'.
 */
export async function inactivatePatient(
  patientId: string,
): Promise<{ success: boolean; error?: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();

  const { error } = await supabase
    .from("patients")
    .update({ status: "inativo" })
    .eq("id", patientId);

  if (error) {
    return { success: false, error: "Não foi possível inativar o paciente." };
  }

  revalidatePath("/recepcao/pacientes");
  revalidatePath(`/recepcao/pacientes/${patientId}`);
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
      const { error: removeError } = await createAdminClient().storage.from("clinic-documents").remove(paths);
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
