"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { canConductFirstAssessment } from "@/lib/anamnese-access";
import type { Database } from "@/lib/database.types";
import type { ActionResult } from "@/lib/action-result";
import { createAdminClient } from "@/lib/supabase/admin";
import { canEditAnamnese, findAnamneseSection, normalizeCid } from "@/lib/anamnese-fields";

type PatientUpdate = Database["public"]["Tables"]["patients"]["Update"];

export async function saveAnamnese(patientId: string, formData: FormData): Promise<ActionResult> {
  // Seção: Diagnóstico e Dados Clínicos
  const cid = String(formData.get("cid") ?? "").trim();
  const supportLevel = String(formData.get("support_level") ?? "").trim();
  const comorbidities = String(formData.get("comorbidities") ?? "").trim();

  // Seção: Queixa e História Atual
  const chiefComplaint = String(formData.get("chief_complaint") ?? "").trim();
  const complaintHistory = String(formData.get("complaint_history") ?? "").trim();

  // Seção: Histórico do Desenvolvimento
  const gestationalHistory = String(formData.get("gestational_history") ?? "").trim();
  const motorDevelopment = String(formData.get("motor_development") ?? "").trim();
  const languageDevelopment = String(formData.get("language_development") ?? "").trim();
  const cognitiveDevelopment = String(formData.get("cognitive_development") ?? "").trim();

  // Seção: Histórico Médico e Saúde
  const allergies = String(formData.get("allergies") ?? "").trim();
  const medications = String(formData.get("medications") ?? "").trim();
  const medicalHistory = String(formData.get("medical_history") ?? "").trim();

  // Seção: Histórico de Tratamentos Anteriores
  const previousTreatments = String(formData.get("previous_treatments") ?? "").trim();
  const treatmentOutcomes = String(formData.get("treatment_outcomes") ?? "").trim();

  // Seção: Contexto Familiar e Escolar
  const familyComposition = String(formData.get("family_composition") ?? "").trim();
  const routine = String(formData.get("routine") ?? "").trim();
  const school = String(formData.get("school") ?? "").trim();

  // Seção: Prioridades da Família
  const familyPriorities = String(formData.get("family_priorities") ?? "").trim();

  // Checkboxes
  const presentedPillars = formData.get("presented_pillars") === "on";
  const presentedAbsencePolicy = formData.get("presented_absence_policy") === "on";
  const presentedProtocols = formData.get("presented_protocols") === "on";

  if (!chiefComplaint && !routine && !familyPriorities) {
    return { success: false, error: "Preencha ao menos a queixa principal ou as prioridades da família." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada — faça login de novo." };

  // A RLS de `anamneses` libera 'terapeuta' inteiro; aqui estreitamos para
  // quem de fato conduz 1ª avaliação (avaliador ou terapeuta escalado para
  // a avaliação deste paciente) — ver lib/anamnese-access.ts.
  if (!(await canConductFirstAssessment(supabase, user.id, patientId))) {
    return { success: false, error: "Você não tem permissão para registrar a 1ª avaliação deste paciente." };
  }

  // Uma anamnese por paciente (a mais recente é a válida) — o unique index
  // não existe no banco (permite reaplicar em reavaliações futuras), então
  // checamos aqui só pra avisar quando já existe uma e evitar duplicidade
  // acidental no cadastro inicial.
  const { count: existing } = await supabase
    .from("anamneses")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", patientId);

  if ((existing ?? 0) > 0) {
    return { success: false, error: "Este paciente já tem uma anamnese registrada." };
  }

  const { error } = await supabase.from("anamneses").insert({
    patient_id: patientId,
    conducted_by: user.id,
    structured: {
      // Queixa e História Atual
      chief_complaint: chiefComplaint || null,
      complaint_history: complaintHistory || null,
      // Histórico do Desenvolvimento
      gestational_history: gestationalHistory || null,
      motor_development: motorDevelopment || null,
      language_development: languageDevelopment || null,
      cognitive_development: cognitiveDevelopment || null,
      // Histórico Médico e Saúde
      allergies: allergies || null,
      medications: medications || null,
      medical_history: medicalHistory || null,
      // Histórico de Tratamentos Anteriores
      previous_treatments: previousTreatments || null,
      treatment_outcomes: treatmentOutcomes || null,
      // Contexto Familiar e Escolar
      family_composition: familyComposition || null,
      routine: routine || null,
      school: school || null,
      // Prioridades da Família
      family_priorities: familyPriorities || null,
    },
    free_text: null,
    presented_pillars: presentedPillars,
    presented_absence_policy: presentedAbsencePolicy,
    presented_protocols: presentedProtocols,
  });

  if (error) {
    return { success: false, error: "Não foi possível salvar a anamnese. Verifique sua permissão para este paciente." };
  }

  // Prioridades da família alimentam o PTS (slide 22 — "a família relatou
  // uma prioridade, mas ela não chegou ao PDI"): não existe coluna própria
  // pra isso em patients, então fica só em anamneses.structured; o
  // formulário do PTS busca de lá.

  // CID, nível de suporte, medicação, alergia e comorbidade são dados da
  // ficha do paciente (não só desta anamnese) — sincroniza em `patients` só
  // quando o avaliador de fato preencheu algo aqui, pra não apagar o que a
  // recepção já tinha coletado no acolhimento.
  const patientClinicalUpdate: PatientUpdate = {};
  if (cid) patientClinicalUpdate.cid = cid;
  if (supportLevel) patientClinicalUpdate.support_level = supportLevel;
  if (allergies) patientClinicalUpdate.allergies = allergies;
  if (medications) patientClinicalUpdate.medication = medications;
  if (comorbidities) patientClinicalUpdate.comorbidities = comorbidities;

  // A RLS de `patients` não libera 'terapeuta' para UPDATE: o avaliador que é
  // terapeuta perdia estes dados em silêncio. A permissão já foi conferida
  // acima (canConductFirstAssessment), então a escrita vai pelo client admin.
  let clinicalSyncFailed = false;
  if (Object.keys(patientClinicalUpdate).length > 0) {
    const { error: clinicalError } = await createAdminClient().from("patients").update(patientClinicalUpdate).eq("id", patientId);
    if (clinicalError) {
      clinicalSyncFailed = true;
      console.error("[Anamnese] Falha ao sincronizar dados clínicos na ficha:", clinicalError.message);
    }
  }

  // Envia a NPS via WhatsApp (Twilio) para o responsável após a conclusão da Anamnese/1ª avaliação
  try {
    const { dispatchAnamneseNps } = await import("@/lib/nps-dispatch");
    await dispatchAnamneseNps(patientId);
  } catch (npsErr) {
    console.error("[Anamnese NPS Dispatch Warning]:", npsErr);
  }

  revalidateAnamnesePaths(patientId);
  if (clinicalSyncFailed) {
    return {
      success: false,
      error: "A anamnese foi salva, mas CID e dados clínicos não chegaram à ficha. Abra a anamnese e use o lápis em Diagnóstico para salvar de novo.",
    };
  }
  return { success: true };
}

function revalidateAnamnesePaths(patientId: string) {
  revalidatePath(`/recepcao/pacientes/${patientId}`);
  revalidatePath(`/recepcao/pacientes/${patientId}/gestao`);
  revalidatePath(`/supervisao/pacientes/${patientId}/anamnese`);
  revalidatePath(`/terapeuta/paciente/${patientId}/anamnese`);
  revalidatePath(`/terapeuta/paciente/${patientId}`);
  revalidatePath("/supervisao/prontuario-unificado");
  revalidatePath("/supervisao");
}

/**
 * Retifica UMA seção da anamnese já registrada. Só quem conduziu a anamnese
 * (`conducted_by`) pode. Não há política de UPDATE em `anamneses` e terapeuta
 * não atualiza `patients`, então a escrita vai pelo client admin, depois da
 * checagem de autoria e de a RLS ter deixado o usuário ler esta anamnese
 * (o que também garante a mesma clínica).
 */
export async function updateAnamneseSection(patientId: string, sectionId: string, formData: FormData): Promise<ActionResult> {
  const section = findAnamneseSection(sectionId);
  if (!section) return { success: false, error: "Seção desconhecida. Recarregue a página e tente de novo." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada — faça login de novo." };

  const { data: existing } = await supabase
    .from("anamneses")
    .select("id, conducted_by, structured")
    .eq("patient_id", patientId)
    .order("conducted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!existing) return { success: false, error: "Anamnese não encontrada para este paciente." };
  if (!canEditAnamnese(user.id, existing.conducted_by)) {
    return { success: false, error: "Só quem conduziu a avaliação pode editar esta anamnese." };
  }

  const patientPatch: PatientUpdate = {};
  const structuredPatch: Record<string, string | null> = {};
  for (const field of section.fields) {
    const raw = String(formData.get(field.key) ?? "").trim();
    if (field.target === "structured") {
      structuredPatch[field.key] = raw || null;
      continue;
    }
    if (field.column === "cid") {
      const cid = normalizeCid(raw);
      if (cid.ok) {
        patientPatch.cid = cid.value;
      } else {
        // Dado legado fora do padrão (ex.: texto livre da recepção): se o avaliador
        // não mexeu no CID, não trava o salvamento dos outros campos da seção.
        const { data: current } = await createAdminClient().from("patients").select("cid").eq("id", patientId).maybeSingle();
        if ((current?.cid ?? "").trim() !== raw) return { success: false, error: cid.error };
      }
    } else if (field.column) {
      patientPatch[field.column] = raw || null;
    }
  }

  const admin = createAdminClient();

  if (Object.keys(patientPatch).length > 0) {
    const { error } = await admin.from("patients").update(patientPatch).eq("id", patientId);
    if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };
  }

  if (Object.keys(structuredPatch).length > 0) {
    const current = (existing.structured as Record<string, unknown> | null) ?? {};
    const { error } = await admin
      .from("anamneses")
      .update({
        structured: {
          ...current,
          ...structuredPatch,
          edited_at: new Date().toISOString(),
          edited_by: user.id,
        },
      })
      .eq("id", existing.id);
    if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };
  }

  revalidateAnamnesePaths(patientId);
  return { success: true };
}

