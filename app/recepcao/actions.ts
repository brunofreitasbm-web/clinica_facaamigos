"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { mergeDuplicatesOf } from "@/lib/patient-merge";
import { setPatientParticular } from "@/app/actions/patient-particular";
import { parsePlanChoice } from "@/lib/plan-choice-pure";
import { EMAIL_RE } from "@/lib/email-format-pure";
import { isParticularInsurerName } from "@/lib/patient-plan-pure";

export type CreateInteressadoInput = {
  fullName: string;
  birthDate: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string;
  guardianRelationship?: string;
  origin?: string;
  chiefComplaint?: string;
  /** id do convênio ou `particular` (obrigatório). Ver lib/plan-choice-pure.ts. */
  planChoice?: string;
  /** Particular: `specialties.value` do que a família fechou. */
  privateSpecialties?: string[];
};

/** Opções do cadastro: convênios (sem a linha "Particular") e especialidades ativas. */
export async function listIntakeOptions(): Promise<{
  insurers: { id: string; name: string }[];
  specialties: { value: string; label: string }[];
}> {
  const supabase = await createClient();
  const [{ data: insurers }, { data: specialties }] = await Promise.all([
    supabase.from("insurers").select("id, name").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    supabase.from("specialties").select("value, label").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("sort_order"),
  ]);
  return { insurers: (insurers ?? []).filter((i) => !isParticularInsurerName(i.name)), specialties: specialties ?? [] };
}

/**
 * Novo paciente (≤ 30 segundos - §9.1 do PRD).
 * Quem a recepção cadastra aqui já falou com um humano da clínica: não é lead. Nasce paciente
 * (status 'avaliacao', aparece em Pacientes) com o plano escolhido: convênio ou particular. Particular segue direto para a Agenda de 1ª avaliação.
 */
export async function createInteressadoAction(input: CreateInteressadoInput): Promise<{ success: boolean; patientId?: string; error?: string }> {
  try {
    const supabase = await createClient();

    if (!input.fullName.trim()) {
      return { success: false, error: "Nome do paciente é obrigatório." };
    }
    if (!input.guardianPhone.trim()) {
      return { success: false, error: "Telefone do responsável é obrigatório." };
    }
    // patients.birth_date é NOT NULL — este formulário gravava "2020-01-01"
    // sempre que o campo vinha vazio, um dado falso indistinguível de uma
    // data real (nenhuma tela sinalizava isso depois). Em vez de inventar
    // dado, exige a data aqui também (mesma regra do formulário completo em
    // app/recepcao/pacientes/novo/page.tsx).
    if (!input.birthDate.trim()) {
      return { success: false, error: "Data de nascimento é obrigatória." };
    }

    const guardianEmail = input.guardianEmail?.trim().toLowerCase() || null;
    if (guardianEmail && !EMAIL_RE.test(guardianEmail)) {
      return { success: false, error: "E-mail do responsável inválido." };
    }

    const plan = parsePlanChoice(input.planChoice);
    if (!plan || plan.kind === "undefined") {
      return { success: false, error: "Escolha o plano: Particular ou o convênio." };
    }
    if (plan.kind === "particular" && !input.privateSpecialties?.length) {
      return { success: false, error: "Marque o que o paciente fechou." };
    }

    // 1. Inserir o paciente já como paciente ('avaliacao'), não como lead.
    const { data: patient, error: patientErr } = await supabase
      .from("patients")
      .insert({
        clinic_id: DEV_CLINIC_ID,
        full_name: input.fullName.trim(),
        birth_date: input.birthDate,
        status: "avaliacao",
        entry_source: input.origin || "Recepção",
        complaint: input.chiefComplaint?.trim() || null,
      })
      .select("id")
      .single();

    if (patientErr || !patient) {
      console.error("Erro ao cadastrar interessado paciente:", patientErr);
      return { success: false, error: patientErr?.message || "Falha ao criar paciente." };
    }

    const { error: guardianErr } = await supabase.from("guardians").insert({
      patient_id: patient.id,
      full_name: input.guardianName.trim() || `Responsável de ${input.fullName.trim()}`,
      phone: input.guardianPhone.trim(),
      email: guardianEmail,
      relationship: input.guardianRelationship || "Responsável",
      is_emergency_contact: true,
      is_financial: true,
    });

    if (guardianErr) {
      console.error("Erro ao cadastrar responsável do interessado:", guardianErr);
      // Paciente já existe sem responsável algum — melhor reportar o erro
      // de verdade pra recepção corrigir na hora do que deixar como se
      // tivesse dado certo (o cadastro rápido não tem tela própria pra
      // adicionar responsável depois, só a ficha completa).
      return {
        success: true,
        patientId: patient.id,
        error: "Paciente cadastrado, mas houve um erro ao salvar o responsável — complete pela ficha do paciente.",
      };
    }

    // Já existia a mesma criança (mesmo responsável/telefone/nascimento)? Fica um só.
    const survivorId = await mergeDuplicatesOf(patient.id);

    // 3. Plano no sobrevivente da mescla.
    let planWarning: string | undefined;
    if (plan.kind === "particular") {
      const res = await setPatientParticular(survivorId, true);
      if (!res.success) planWarning = res.error;
      else {
        const { error: specialtiesErr } = await supabase
          .from("patients")
          .update({ private_specialties: input.privateSpecialties })
          .eq("id", survivorId);
        if (specialtiesErr) planWarning = "Paciente cadastrado, mas as especialidades não foram salvas. Marque na ficha do paciente.";
      }
    } else {
      const { data: existing } = await supabase.from("patient_insurance").select("id").eq("patient_id", survivorId).limit(1);
      if (!existing?.length) {
        const { error: insuranceErr } = await supabase.from("patient_insurance").insert({ patient_id: survivorId, insurer_id: plan.insurerId });
        if (insuranceErr) planWarning = "Paciente cadastrado, mas o plano não foi salvo. Defina o plano no item da Fila de entrada.";
      }
    }

    revalidatePath("/recepcao", "layout");

    return { success: true, patientId: survivorId, ...(planWarning ? { error: planWarning } : {}) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Erro inesperado ao criar interessado.";
    return { success: false, error: msg };
  }
}
