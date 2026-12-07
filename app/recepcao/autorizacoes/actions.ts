"use server";

// Ações da área Autorizações (app/recepcao/autorizacoes) que não existiam em
// outro lugar: pedir ao plano uma terapia que o paciente vai começar e listar os
// documentos do paciente no próprio painel. Renovar, robô e resposta do plano
// reaproveitam as ações de app/recepcao/pacientes/pendencias.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { DOCUMENT_CATEGORIES } from "@/lib/document-categories";
import { robotPortalForInsurer } from "@/lib/portal-robot-pure";
import { validateRenewalPeriod, type RenewalPeriodInput } from "@/app/recepcao/pacientes/pendencias/authorization-renewal-pure";

type Fail = { success: false; error: string };

/**
 * Terapia nova no pedido de autorização: grava uma guia "pendente" sem guia
 * anterior, no plano do robô do paciente. Em seguida a tela abre o formulário do
 * robô, que já traz essa terapia junto com as do último pedido.
 */
export async function requestNewTherapy(
  patientId: string,
  input: { procedureCode: string } & RenewalPeriodInput,
): Promise<{ success: true; authorizationId: string } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };

  const code = input.procedureCode.replace(/\D/g, "");
  if (code.length < 6) return { success: false, error: "Escolha a terapia ou digite o código do plano (só números)." };
  const invalid = validateRenewalPeriod(input);
  if (invalid) return { success: false, error: invalid };

  const supabase = await createClient();
  const { data: plans } = await supabase
    .from("patient_insurance")
    .select("id, insurers(name)")
    .eq("patient_id", patientId)
    .eq("is_private", false);
  const plan = ((plans ?? []) as { id: string; insurers: { name: string } | { name: string }[] | null }[]).find((p) =>
    robotPortalForInsurer(Array.isArray(p.insurers) ? p.insurers[0]?.name : p.insurers?.name),
  );
  if (!plan) return { success: false, error: "Paciente sem carteirinha do plano do robô. Cadastre a carteirinha na ficha." };

  const { data: open } = await supabase
    .from("authorizations")
    .select("status")
    .eq("patient_insurance_id", plan.id)
    .eq("procedure_code", code)
    .in("status", ["pendente", "ativa"])
    .limit(1);
  const existing = (open ?? [])[0] as { status: string } | undefined;
  if (existing?.status === "ativa") return { success: false, error: "O paciente já tem guia ativa dessa terapia. Use “Renovar pelo robô” na linha dela." };
  if (existing) return { success: false, error: "Essa terapia já foi pedida e espera resposta do plano." };

  const { data: created, error } = await supabase
    .from("authorizations")
    .insert({
      patient_insurance_id: plan.id,
      procedure_code: code,
      sessions_authorized: input.sessions,
      valid_from: input.validFrom,
      valid_to: input.validTo,
      status: "pendente",
      requested_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !created) return { success: false, error: "Não foi possível registrar o pedido da terapia. Tente de novo." };

  revalidatePath("/recepcao/autorizacoes");
  revalidatePath(`/recepcao/pacientes/${patientId}`);
  return { success: true, authorizationId: created.id };
}

export type PatientDocumentRow = {
  id: string;
  category: string;
  label: string;
  name: string;
  uploadedAt: string;
  validUntil: string | null;
};

/** Documentos do paciente para o painel de Autorizações (os mais recentes primeiro). */
export async function listPatientDocuments(patientId: string): Promise<{ success: true; documents: PatientDocumentRow[] } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("id, category, storage_path, uploaded_at, valid_until")
    .eq("patient_id", patientId)
    .order("uploaded_at", { ascending: false })
    .limit(60);
  if (error) return { success: false, error: "Não foi possível carregar os documentos. Tente de novo." };

  const labels = new Map<string, string>(DOCUMENT_CATEGORIES.map((c) => [c.value, c.label]));
  return {
    success: true,
    documents: (data ?? []).map((d) => ({
      id: d.id,
      category: d.category,
      label: labels.get(d.category) ?? "Documento",
      name: decodeURIComponent(d.storage_path.split("/").pop() ?? "arquivo"),
      uploadedAt: d.uploaded_at,
      validUntil: d.valid_until,
    })),
  };
}
