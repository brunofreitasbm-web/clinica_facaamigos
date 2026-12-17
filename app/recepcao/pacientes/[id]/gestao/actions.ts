"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/action-result";
import { EMAIL_RE } from "@/lib/email-format-pure";
import { setPatientParticular } from "@/app/actions/patient-particular";

function revalidatePatient(patientId: string) {
  revalidatePath(`/recepcao/pacientes/${patientId}/gestao`);
  // A ficha de recepção (app/recepcao/pacientes/[id]) mostra os mesmos dados
  // básicos do paciente (nome/nascimento/telefone) via EditBasicsForm — as
  // duas telas precisam ficar em sincronia depois de qualquer escrita aqui.
  revalidatePath(`/recepcao/pacientes/${patientId}`);
  // A lista de Pacientes mostra pílulas e dados da linha.
  revalidatePath("/recepcao/pacientes");
}

export async function addPatientTag(patientId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { success: false, error: "Digite um nome para a tag." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("patient_tags")
    .insert({ patient_id: patientId, label, created_by: user?.id ?? null });

  if (error) return { success: false, error: "Não foi possível adicionar a tag." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function removePatientTag(patientId: string, tagId: string): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase.from("patient_tags").delete().eq("id", tagId);
  if (error) return { success: false, error: "Não foi possível remover a tag." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function addPatientInsurance(patientId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const insurerId = String(formData.get("insurer_id") ?? "");
  const planName = String(formData.get("plan_name") ?? "").trim();
  const cardNumber = String(formData.get("card_number") ?? "").trim();

  if (!insurerId) return { success: false, error: "Selecione um plano de saúde." };

  if (insurerId === "particular") {
    const result = await setPatientParticular(patientId, true);
    revalidatePatient(patientId);
    return result;
  }

  const supabase = await createClient();
  const { error } = await supabase.from("patient_insurance").insert({
    patient_id: patientId,
    insurer_id: insurerId,
    plan_name: planName || null,
    card_number: cardNumber || null,
    is_private: false,
  });

  if (error) return { success: false, error: "Não foi possível adicionar o plano de saúde." };
  // Passou a ter convênio: deixa de ser particular.
  await supabase.from("patient_insurance").delete().eq("patient_id", patientId).eq("is_private", true);

  revalidatePatient(patientId);
  return { success: true };
}

export async function updatePrivateSpecialties(patientId: string, values: string[]): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  if (!values.length) return { success: false, error: "Marque o que o paciente fechou." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("patients").update({ private_specialties: values }).eq("id", patientId).select("id");
  if (error || !data?.length) return { success: false, error: "Não foi possível salvar. Peça à recepção." };

  revalidatePatient(patientId);
  revalidatePath("/supervisao/particulares");
  return { success: true };
}

export async function updatePatientInsurance(patientId: string, patientInsuranceId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const insurerId = String(formData.get("insurer_id") ?? "");
  const planName = String(formData.get("plan_name") ?? "").trim();
  const cardNumber = String(formData.get("card_number") ?? "").trim();

  if (!insurerId) return { success: false, error: "Selecione um plano de saúde." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("patient_insurance")
    .update({ insurer_id: insurerId, plan_name: planName || null, card_number: cardNumber || null })
    .eq("id", patientInsuranceId);

  if (error) return { success: false, error: "Não foi possível atualizar o plano de saúde." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function deletePatientInsurance(patientId: string, patientInsuranceId: string): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase.from("patient_insurance").delete().eq("id", patientInsuranceId);

  if (error) {
    return {
      success: false,
      error: "Não foi possível remover o plano de saúde (pode haver autorizações vinculadas a ele).",
    };
  }

  revalidatePatient(patientId);
  return { success: true };
}

export async function addPatientCharge(patientId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const description = String(formData.get("description") ?? "").trim();
  const amountRaw = String(formData.get("amount") ?? "").replace(",", ".");
  const amount = Number(amountRaw);
  const dueDate = String(formData.get("due_date") ?? "");

  if (!description || !amountRaw || !Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: "Preencha a descrição e um valor válido." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.from("patient_charges").insert({
    patient_id: patientId,
    description,
    amount,
    due_date: dueDate || null,
    created_by: user?.id ?? null,
  });

  if (error) return { success: false, error: "Não foi possível registrar a cobrança." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function markChargePaid(patientId: string, chargeId: string): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase
    .from("patient_charges")
    .update({ status: "pago", paid_at: new Date().toISOString() })
    .eq("id", chargeId);

  if (error) return { success: false, error: "Não foi possível marcar a cobrança como paga." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function cancelCharge(patientId: string, chargeId: string): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase.from("patient_charges").update({ status: "cancelado" }).eq("id", chargeId);

  if (error) return { success: false, error: "Não foi possível cancelar a cobrança." };

  revalidatePatient(patientId);
  return { success: true };
}

export async function updatePatientBasics(patientId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const fullName = String(formData.get("full_name") ?? "").trim();
  const birthDate = String(formData.get("birth_date") ?? "");
  const phone = String(formData.get("phone") ?? "").trim();
  const guardianId = String(formData.get("guardian_id") ?? "");
  const guardianEmail = String(formData.get("guardian_email") ?? "").trim();
  const complaint = String(formData.get("complaint") ?? "").trim();
  const cid = String(formData.get("cid") ?? "").trim();
  const supportLevel = String(formData.get("support_level") ?? "").trim();
  const medication = String(formData.get("medication") ?? "").trim();
  const allergies = String(formData.get("allergies") ?? "").trim();
  const comorbidities = String(formData.get("comorbidities") ?? "").trim();
  const entrySource = String(formData.get("entry_source") ?? "").trim();
  const addressCep = String(formData.get("address_cep") ?? "").trim();
  const addressLogradouro = String(formData.get("address_logradouro") ?? "").trim();
  const addressNumero = String(formData.get("address_numero") ?? "").trim();
  const addressComplemento = String(formData.get("address_complemento") ?? "").trim();
  const addressBairro = String(formData.get("address_bairro") ?? "").trim();
  const addressCidade = String(formData.get("address_cidade") ?? "").trim();
  const addressUf = String(formData.get("address_uf") ?? "").trim().toUpperCase();

  if (!fullName || !birthDate) {
    return { success: false, error: "Preencha nome e data de nascimento." };
  }

  if (addressUf && !/^[A-Z]{2}$/.test(addressUf)) {
    return { success: false, error: "UF do endereço deve ter 2 letras (ex.: PA)." };
  }

  if (guardianEmail && !EMAIL_RE.test(guardianEmail)) {
    return { success: false, error: "E-mail do responsável inválido. Confira e tente de novo." };
  }

  const supabase = await createClient();

  const { error: patientError } = await supabase
    .from("patients")
    .update({
      full_name: fullName,
      birth_date: birthDate,
      complaint: complaint || null,
      cid: cid || null,
      support_level: supportLevel || null,
      medication: medication || null,
      allergies: allergies || null,
      comorbidities: comorbidities || null,
      entry_source: entrySource || null,
      address_cep: addressCep || null,
      address_logradouro: addressLogradouro || null,
      address_numero: addressNumero || null,
      address_complemento: addressComplemento || null,
      address_bairro: addressBairro || null,
      address_cidade: addressCidade || null,
      address_uf: addressUf || null,
    })
    .eq("id", patientId);

  if (patientError) return { success: false, error: "Não foi possível atualizar os dados do paciente." };

  if (phone && guardianId) {
    const { error: guardianError } = await supabase.from("guardians").update({ phone }).eq("id", guardianId);
    if (guardianError) return { success: false, error: "Paciente salvo, mas houve erro ao atualizar o telefone." };
  }
  if (guardianEmail && guardianId) {
    const { error: emailError } = await supabase.from("guardians").update({ email: guardianEmail }).eq("id", guardianId);
    if (emailError) return { success: false, error: "Paciente salvo, mas houve erro ao atualizar o e-mail." };
  }

  revalidatePatient(patientId);
  return { success: true };
}

/**
 * Equipe de avaliação (Módulo 3 MAAIS, slide 23): terapeuta avaliador ou
 * supervisor de área, vinculados via `patient_access` com
 * `access_type='terapeuta'` (mantém a RLS de prontuário/PTS/protocolos
 * funcionando pra esse profissional) e `role_in_team` marcando o papel
 * específico na equipe deste paciente. Um trigger de banco conclui a etapa
 * `equipe_definida` do checklist assim que houver ao menos 1
 * terapeuta_avaliador e 1 supervisor_area ativos.
 */
export async function addTeamMember(patientId: string, formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const profileId = String(formData.get("profile_id") ?? "");
  const roleInTeam = String(formData.get("role_in_team") ?? "");
  const discipline = String(formData.get("discipline") ?? "").trim();

  if (!profileId || !["terapeuta_avaliador", "supervisor_area"].includes(roleInTeam)) {
    return { success: false, error: "Selecione o terapeuta e o papel na equipe." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.from("patient_access").insert({
    patient_id: patientId,
    profile_id: profileId,
    access_type: "terapeuta",
    role_in_team: roleInTeam,
    discipline: discipline || null,
    granted_by: user?.id ?? null,
  });

  if (error) return { success: false, error: "Não foi possível adicionar este terapeuta à equipe." };

  revalidatePatient(patientId);
  revalidatePath("/supervisao");
  return { success: true };
}

export async function revokeTeamMember(patientId: string, patientAccessId: string): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase
    .from("patient_access")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", patientAccessId);

  if (error) return { success: false, error: "Não foi possível remover este terapeuta da equipe." };

  revalidatePatient(patientId);
  revalidatePath("/supervisao");
  return { success: true };
}

export async function setPatientArchived(patientId: string, archived: boolean): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();

  if (archived) {
    const { error } = await supabase.from("patients").update({ status: "arquivado" }).eq("id", patientId);
    if (error) return { success: false, error: "Não foi possível arquivar o paciente." };
  } else {
    // Não existe coluna que guarde o status anterior ao arquivamento —
    // reconstrói a partir do audit_log (mesmo princípio de
    // patient_status_as_of, 20260904000013) em vez de forçar 'ativo' pra
    // todo mundo, o que promovia até quem só era 'interessado'/'avaliacao'
    // direto pro fim do funil de entrada. audit_log_read só libera pra
    // gestor — quem desarquiva normalmente é a recepção, então usa o
    // admin client só pra esta leitura pontual (mesmo padrão de
    // lib/anamnesis-prefill.ts).
    const admin = createAdminClient();
    const { data: lastArchiveEntry } = await admin
      .from("audit_log")
      .select("before")
      .eq("table_name", "patients")
      .eq("row_id", patientId)
      .eq("action", "UPDATE")
      .contains("after", { status: "arquivado" })
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const before = lastArchiveEntry?.before as { status?: string } | null;
    const restoredStatus = before?.status ?? "ativo";

    const { error } = await supabase.from("patients").update({ status: restoredStatus }).eq("id", patientId);
    if (error) return { success: false, error: "Não foi possível reativar o paciente." };
  }

  revalidatePatient(patientId);
  revalidatePath("/gestor/cadastros/pacientes");
  revalidatePath("/supervisao/prontuario-unificado");
  return { success: true };
}

/**
 * Convite para a família preencher a ficha do paciente por link público
 * (app/ficha/[token]). Escrita normal, autenticada: a RLS de
 * `patient_intake_form_tokens` já limita a recepção/supervisão/gestão, então
 * aqui não entra service-role — quem usa service-role é só a rota pública,
 * que não tem sessão.
 *
 * Gerar um link novo revoga os anteriores ainda abertos: dois convites vivos
 * para o mesmo paciente significam dois links circulando no WhatsApp da
 * família, e o antigo é justamente o que costuma vazar.
 */
export async function createIntakeFormLink(
  patientId: string,
): Promise<{ success: true; path: string } | { success: false; error: string }> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  await supabase
    .from("patient_intake_form_tokens")
    .update({ active: false, revoked_at: new Date().toISOString() })
    .eq("patient_id", patientId)
    .is("submitted_at", null)
    .eq("active", true);

  const { data, error } = await supabase
    .from("patient_intake_form_tokens")
    .insert({ patient_id: patientId, created_by: user?.id ?? null })
    .select("token")
    .single();

  if (error || !data) {
    return { success: false, error: "Não foi possível gerar o link da ficha." };
  }

  // Devolve o caminho, não a URL absoluta: o projeto não tem env de host
  // (nem helper de origin no servidor) e quem chama roda no navegador, onde
  // `window.location.origin` já é a resposta certa — mesmo caminho que
  // lib/print-coupon.ts usa para absolutizar o logo do cupom.
  revalidatePatient(patientId);
  return { success: true, path: `/ficha/${data.token}` };
}

// ---------------------------------------------------------------------------
// Convites de agenda (Google Calendar) para responsáveis
// ---------------------------------------------------------------------------

export async function updateGuardianEmail(
  patientId: string,
  guardianId: string,
  email: string,
): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const trimmed = email.trim();
  if (trimmed && !EMAIL_RE.test(trimmed)) {
    return { success: false, error: "E-mail inválido." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("guardians")
    .update({ email: trimmed || null })
    .eq("id", guardianId)
    .eq("patient_id", patientId);

  if (error) return { success: false, error: "Não foi possível salvar o e-mail." };

  revalidatePatient(patientId);
  return { success: true };
}

/**
 * O opt-in liga o envio de convite de agenda (supabase/functions/
 * sync-google-calendar) a cada atendimento do paciente — verifica o e-mail
 * no servidor (não só na UI) porque sem endereço não há pra onde mandar o
 * convite.
 */
export async function updateGuardianCalendarOptIn(
  patientId: string,
  guardianId: string,
  optIn: boolean,
): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();

  if (optIn) {
    const { data: guardian } = await supabase
      .from("guardians")
      .select("email")
      .eq("id", guardianId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (!guardian?.email) {
      return { success: false, error: "Cadastre um e-mail para este responsável antes de ativar o convite." };
    }
  }

  const { error } = await supabase
    .from("guardians")
    .update({ google_calendar_opt_in: optIn })
    .eq("id", guardianId)
    .eq("patient_id", patientId);

  if (error) return { success: false, error: "Não foi possível atualizar a preferência de convite." };

  revalidatePatient(patientId);
  return { success: true };
}

