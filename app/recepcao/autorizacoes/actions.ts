"use server";

// Ações da área Autorizações (app/recepcao/autorizacoes): médico do paciente,
// documentos do painel, desistir de terapia pedida, conferir no portal e o
// registro automático. O pedido ao plano é o formulário do robô
// (app/recepcao/pacientes/pendencias/portal-robot-actions.ts).

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import { requireStaff } from "@/lib/require-staff";
import { DOCUMENT_CATEGORIES } from "@/lib/document-categories";
import { monthRange, normalizeProfessional, suggestedReferenceMonth, type PortalRobotProfessional } from "@/lib/portal-robot-pure";
import { loadAuthorizationsBoard } from "@/lib/autorizacoes/load-board";
import { renewalCandidates } from "@/lib/autorizacoes/board-pure";

type Fail = { success: false; error: string };

export type PatientDocumentRow = {
  id: string;
  category: string;
  label: string;
  name: string;
  uploadedAt: string;
  validUntil: string | null;
  /** Enviado há pouco: pode ser excluído (envio por engano). */
  deletable: boolean;
};

/** Documento só pode ser excluído até tantos dias depois de enviado (prontuário fica guardado). */
const DELETE_WINDOW_DAYS = 7;

function withinDeleteWindow(uploadedAt: string, now = Date.now()): boolean {
  return now - Date.parse(uploadedAt) <= DELETE_WINDOW_DAYS * 86_400_000;
}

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
      deletable: withinDeleteWindow(d.uploaded_at),
    })),
  };
}

// ---------------------------------------------------------------- médico do paciente

export type RobotProfessionalOption = PortalRobotProfessional & { id: string };

const MISSING_DOCTOR_COLUMN =
  "O médico do paciente ainda não foi ativado no banco (falta a migration 20261208120000_patients_robot_professional). Avise o responsável pelo sistema.";

function missingColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST204" || error.code === "42703" || /column .* does not exist|Could not find the '.*' column/i.test(error.message ?? "");
}

/** Médico solicitante do paciente e os médicos já usados pela clínica (para escolher). */
export async function getPatientDoctor(
  patientId: string,
): Promise<{ success: true; professionalId: string | null; professionals: RobotProfessionalOption[]; available: boolean } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };

  // Coluna e tabela do robô ainda fora dos tipos gerados (mesmo cast de portal-robot-actions).
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const [patientRes, profsRes] = await Promise.all([
    supabase.from("patients").select("portal_robot_professional_id").eq("id", patientId).maybeSingle(),
    supabase.from("portal_robot_professionals").select("id, name, council, register, uf, cbo").eq("active", true).order("name"),
  ]);
  if (profsRes.error) return { success: false, error: "Não foi possível carregar os médicos. Tente de novo." };
  const available = !missingColumn(patientRes.error);
  const row = patientRes.data as { portal_robot_professional_id?: string | null } | null;
  return {
    success: true,
    professionalId: available ? (row?.portal_robot_professional_id ?? null) : null,
    professionals: ((profsRes.data ?? []) as RobotProfessionalOption[]).map((p) => ({ ...p, uf: p.uf ?? "" })) as RobotProfessionalOption[],
    available,
  };
}

/**
 * Define o médico solicitante do paciente: um já cadastrado (id) ou um novo
 * (nome, conselho, nº, UF, CBO), que passa a valer em todos os pedidos do robô.
 */
export async function setPatientDoctor(
  patientId: string,
  choice: { professionalId: string } | { professional: PortalRobotProfessional },
): Promise<{ success: true; professionalId: string } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  // Coluna e tabela do robô ainda fora dos tipos gerados (mesmo cast de portal-robot-actions).
  const supabase = (await createClient()) as unknown as SupabaseClient;

  let professionalId: string;
  if ("professionalId" in choice) {
    professionalId = choice.professionalId;
  } else {
    const parsed = normalizeProfessional(choice.professional);
    if (!parsed.ok) return { success: false, error: parsed.error };
    const { data: patient } = await supabase.from("patients").select("clinic_id").eq("id", patientId).maybeSingle();
    if (!patient) return { success: false, error: "Paciente não encontrado." };
    const { data: saved, error } = await supabase
      .from("portal_robot_professionals")
      .upsert({ clinic_id: patient.clinic_id, ...parsed.value, active: true }, { onConflict: "clinic_id,council,register" })
      .select("id")
      .single();
    if (error || !saved) return { success: false, error: "Não foi possível salvar o médico. Tente de novo." };
    professionalId = saved.id;
  }

  const { error } = await supabase.from("patients").update({ portal_robot_professional_id: professionalId }).eq("id", patientId);
  if (missingColumn(error)) return { success: false, error: MISSING_DOCTOR_COLUMN };
  if (error) return { success: false, error: "Não foi possível salvar o médico do paciente. Tente de novo." };
  return { success: true, professionalId };
}

// ---------------------------------------------------------------- desistir de uma terapia pedida

const ROBOT_OPEN = ["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado"];
const ROBOT_SENT = ["enviado", "verificar"];

/**
 * "Não pedir mais": apaga a guia "pendente" (renovação ou terapia nova) que ainda
 * não foi enviada ao plano. Simulações dela passam para outra terapia pendente do
 * paciente, para o histórico e o próximo formulário não se perderem.
 */
export async function cancelTherapyRequest(authorizationId: string): Promise<{ success: true } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;

  const { data: auth } = await supabase
    .from("authorizations")
    .select("id, status, patient_insurance_id")
    .eq("id", authorizationId)
    .maybeSingle();
  if (!auth) return { success: false, error: "Pedido não encontrado. Atualize a página." };
  if (auth.status !== "pendente") return { success: false, error: "Só dá para tirar terapia que ainda espera envio ao plano." };

  const { data: jobs, error: jobsError } = await supabase.from("portal_robot_jobs").select("id, status").eq("authorization_id", authorizationId);
  const list = jobsError ? [] : ((jobs ?? []) as { id: string; status: string }[]);
  if (list.some((j) => ROBOT_OPEN.includes(j.status))) {
    return { success: false, error: "O robô está com este pedido agora. Cancele no quadro “Pedido ao plano” e tente de novo." };
  }
  if (list.some((j) => ROBOT_SENT.includes(j.status))) {
    return { success: false, error: "Este pedido já foi enviado ao plano. Use “Registrar resposta do plano” quando o plano responder." };
  }

  if (list.length > 0) {
    const { data: other } = await supabase
      .from("authorizations")
      .select("id")
      .eq("patient_insurance_id", auth.patient_insurance_id)
      .eq("status", "pendente")
      .neq("id", authorizationId)
      .limit(1);
    const keep = ((other ?? []) as { id: string }[])[0];
    if (keep) await supabase.from("portal_robot_jobs").update({ authorization_id: keep.id }).eq("authorization_id", authorizationId);
  }

  const { error } = await supabase.from("authorizations").delete().eq("id", authorizationId).eq("status", "pendente");
  if (error?.code === "23503") {
    return { success: false, error: "Este pedido já está ligado a atendimentos e não pode ser tirado aqui. Abra a ficha do paciente." };
  }
  if (error) return { success: false, error: "Não foi possível tirar a terapia do pedido. Tente de novo." };

  revalidatePath("/recepcao/autorizacoes");
  revalidatePath("/recepcao/pacientes/pendencias");
  return { success: true };
}

// ---------------------------------------------------------------- excluir documento enviado por engano

const ROBOT_USED = ["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado", "enviado", "verificar"];

/**
 * Exclui um documento enviado por engano: só até 7 dias depois do envio e se ele não foi
 * (nem está sendo) anexado a uma guia pelo robô. Fora isso o documento é prontuário e fica.
 * `documents` não tem policy de DELETE: a RLS de leitura confere o acesso e o client admin
 * apaga a linha e o arquivo, depois das regras acima.
 */
export async function deleteMistakenDocument(documentId: string): Promise<{ success: true } | Fail> {
  const staff = await requireStaff(["recepcao", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return { success: false, error: "Documento não encontrado." };

  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { data: doc } = await supabase.from("documents").select("id, patient_id, storage_path, uploaded_at").eq("id", documentId).maybeSingle();
  if (!doc) return { success: false, error: "Documento não encontrado." };
  if (!withinDeleteWindow(doc.uploaded_at)) {
    return { success: false, error: `Só dá para excluir documento enviado nos últimos ${DELETE_WINDOW_DAYS} dias. Este faz parte do prontuário.` };
  }

  const { data: jobs, error: jobsError } = await supabase.from("portal_robot_jobs").select("status").eq("payload->laudo->>file_id", documentId);
  if (!jobsError && ((jobs ?? []) as { status: string }[]).some((j) => ROBOT_USED.includes(j.status))) {
    return { success: false, error: "Este documento foi anexado a uma guia pelo robô e não pode ser excluído." };
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { success: false, error: "Não foi possível excluir agora. Tente de novo." };
  }
  const { error } = await admin.from("documents").delete().eq("id", documentId);
  if (error?.code === "23503") return { success: false, error: "Este documento está ligado a outro registro (cadastro ou guia) e não pode ser excluído." };
  if (error) return { success: false, error: "Não foi possível excluir. Tente de novo." };
  await admin.storage.from(CLINIC_DOCUMENTS_BUCKET).remove([doc.storage_path]);

  revalidatePath(`/recepcao/pacientes/${doc.patient_id}`);
  return { success: true };
}

// ---------------------------------------------------------------- conferir agora no portal

/**
 * "Conferir agora": marca as guias enviadas (de um paciente ou todas) para o robô
 * consultar no portal na próxima volta, sem esperar a rodada de 30 min. O agente
 * 1.4.0+ vê o pedido em menos de 1 minuto (rota claim → check_now).
 */
export async function requestPlanCheckNow(patientId: string | null): Promise<{ success: true; count: number } | Fail> {
  const staff = await requireStaff(["recepcao", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;

  let query = supabase.from("portal_robot_jobs").select("id, result").in("status", ["enviado", "verificar"]).not("result->>guide_number", "is", null);
  if (patientId) query = query.eq("patient_id", patientId);
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data, error } = await query.gte("requested_at", since).limit(100);
  if (error) return { success: false, error: "Não foi possível pedir a conferência. Tente de novo." };

  const now = new Date().toISOString();
  const jobs = (data ?? []) as { id: string; result: Record<string, unknown> | null }[];
  const results = await Promise.all(
    jobs.map((j) => supabase.from("portal_robot_jobs").update({ result: { ...(j.result ?? {}), plan_check_requested_at: now } }).eq("id", j.id)),
  );
  if (results.some((r) => r.error)) return { success: false, error: "Não foi possível pedir a conferência de todas as guias. Tente de novo." };
  return { success: true, count: jobs.length };
}

// ---------------------------------------------------------------- guia TISS de guia antiga

/**
 * Guia registrada sem o robô (ex.: à mão): pede ao robô para achar a guia no portal pelo
 * nº da guia do prestador e baixar a guia TISS. Cria um registro de consulta
 * (payload.lookup_only, já "enviado", sem terapias) que só serve para a conferência;
 * ele não vira pedido, não entra no formulário e não marca terapia como enviada.
 */
export async function requestOldGuideTiss(authorizationId: string): Promise<{ success: true; count: number } | Fail> {
  const staff = await requireStaff(["recepcao", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;

  const { data: auth } = await supabase
    .from("authorizations")
    .select("id, guide_number, valid_from, requested_at, created_at, patient_insurance(patient_id, card_number, patients(full_name, clinic_id))")
    .eq("id", authorizationId)
    .maybeSingle();
  type Row = {
    id: string;
    guide_number: string | null;
    valid_from: string;
    requested_at: string | null;
    created_at: string;
    patient_insurance: { patient_id: string; card_number: string | null; patients: { full_name: string | null; clinic_id: string } | null } | null;
  };
  const row = auth as unknown as Row | null;
  const guide = (row?.guide_number ?? "").replace(/\D/g, "");
  const plan = row?.patient_insurance;
  if (!row || !plan?.patients) return { success: false, error: "Guia não encontrada. Atualize a página." };
  if (!guide) return { success: false, error: "Esta guia não tem número registrado para buscar no portal." };

  const now = new Date().toISOString();
  const { data: existing } = await supabase
    .from("portal_robot_jobs")
    .select("id, result")
    .eq("authorization_id", row.id)
    .not("payload->lookup_only", "is", null)
    .limit(1)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("portal_robot_jobs")
      .update({ result: { ...((existing.result as Record<string, unknown> | null) ?? {}), plan_check_requested_at: now } })
      .eq("id", existing.id);
    if (error) return { success: false, error: "Não foi possível pedir a busca. Tente de novo." };
    return { success: true, count: 1 };
  }

  const { error } = await supabase.from("portal_robot_jobs").insert({
    clinic_id: plan.patients.clinic_id,
    authorization_id: row.id,
    patient_id: plan.patient_id,
    mode: "autorizar",
    status: "enviado",
    payload: { lookup_only: true, patient_name: plan.patients.full_name, card_number: (plan.card_number ?? "").replace(/\D/g, ""), procedures: [] },
    result: { guide_number: guide, plan_check_requested_at: now },
    // Período da pesquisa no portal sai desta data (a guia é antiga).
    requested_at: row.requested_at ?? `${row.valid_from}T12:00:00Z`,
    finished_at: now,
    requested_by: staff.userId,
  });
  if (error) return { success: false, error: "Não foi possível pedir a busca da guia. Tente de novo." };
  return { success: true, count: 1 };
}

// ---------------------------------------------------------------- desfazer o registro automático

/**
 * "Desfazer" do registro automático: cada guia volta a pendente como estava, e a resposta
 * lida fica para a recepção conferir e registrar à mão. Guia que já teve sessão usada
 * não volta (avisa).
 */
export async function undoAutoRegistration(jobId: string): Promise<{ success: true; kept: number } | Fail> {
  const staff = await requireStaff(["recepcao", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;

  const { data: job } = await supabase.from("portal_robot_jobs").select("id, result").eq("id", jobId).maybeSingle();
  type Reg = { at: string; undone_at?: string; entries: { id: string; outcome: string; previous: Record<string, unknown> }[] };
  const result = (job?.result as (Record<string, unknown> & { auto_registered?: Reg }) | null) ?? null;
  const reg = result?.auto_registered;
  if (!job || !reg || reg.undone_at) return { success: false, error: "Não há registro automático para desfazer. Atualize a página." };

  let kept = 0;
  for (const e of reg.entries) {
    const { data: auth } = await supabase.from("authorizations").select("status, sessions_used").eq("id", e.id).maybeSingle();
    const expected = e.outcome === "negada" ? "negada" : "ativa";
    if (!auth || auth.status !== expected || (auth.sessions_used ?? 0) > 0) {
      kept++;
      continue;
    }
    const { error } = await supabase
      .from("authorizations")
      .update({ ...e.previous, status: "pendente", approved_at: null })
      .eq("id", e.id)
      .eq("status", expected);
    if (error) kept++;
  }
  const { error } = await supabase
    .from("portal_robot_jobs")
    .update({ result: { ...result, auto_registered: { ...reg, undone_at: new Date().toISOString() } } })
    .eq("id", job.id);
  if (error) return { success: false, error: "Desfeito em parte. Atualize a página e confira." };

  revalidatePath("/recepcao/autorizacoes");
  return { success: true, kept };
}

// ---------------------------------------------------------------- preparar renovações

/**
 * "Preparar renovações": para cada terapia com guia acabando (ou vencida há pouco) e sem
 * pedido, cria a guia pendente da renovação — mesmas sessões da guia atual, mês de
 * referência sugerido. No painel ela vira o "Pedido · Ainda não enviado ao plano" e a
 * recepção só confere e envia pelo robô. `patientIds` null = todos os pacientes da tela.
 */
export async function prepareRenewals(patientIds: string[] | null): Promise<{ success: true; prepared: number; patients: number } | Fail> {
  const staff = await requireStaff(["recepcao", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;

  const board = await loadAuthorizationsBoard();
  const items = patientIds ? board.items.filter((i) => patientIds.includes(i.patientId)) : board.items;
  const wanted = items.map((i) => ({ patientId: i.patientId, candidates: renewalCandidates(i, board.today) })).filter((w) => w.candidates.length > 0);
  if (wanted.length === 0) return { success: true, prepared: 0, patients: 0 };

  const ids = wanted.flatMap((w) => w.candidates.map((c) => c.previousId));
  const { data: rows, error } = await supabase.from("authorizations").select("id, patient_insurance_id, procedure_code").in("id", ids);
  if (error) return { success: false, error: "Não foi possível preparar as renovações. Tente de novo." };
  const previous = new Map(((rows ?? []) as { id: string; patient_insurance_id: string; procedure_code: string }[]).map((r) => [r.id, r]));

  // Outra pessoa pode ter pedido no meio tempo: não duplica pendente do mesmo código no mesmo plano.
  const plans = [...new Set([...previous.values()].map((r) => r.patient_insurance_id))];
  const { data: open } = await supabase.from("authorizations").select("patient_insurance_id, procedure_code").in("patient_insurance_id", plans).eq("status", "pendente");
  const taken = new Set(((open ?? []) as { patient_insurance_id: string; procedure_code: string }[]).map((o) => `${o.patient_insurance_id}:${o.procedure_code}`));

  const period = monthRange(suggestedReferenceMonth(new Date()));
  const now = new Date().toISOString();
  const inserts = wanted.flatMap((w) =>
    w.candidates.flatMap((c) => {
      const prev = previous.get(c.previousId);
      if (!prev || taken.has(`${prev.patient_insurance_id}:${prev.procedure_code}`)) return [];
      taken.add(`${prev.patient_insurance_id}:${prev.procedure_code}`);
      return [
        {
          patient_insurance_id: prev.patient_insurance_id,
          procedure_code: prev.procedure_code,
          sessions_authorized: c.sessions,
          valid_from: period.from,
          valid_to: period.to,
          status: "pendente",
          requested_at: now,
          previous_authorization_id: prev.id,
        },
      ];
    }),
  );
  if (inserts.length === 0) return { success: true, prepared: 0, patients: 0 };
  const { error: insertError } = await supabase.from("authorizations").insert(inserts);
  if (insertError) return { success: false, error: "Não foi possível preparar as renovações. Tente de novo." };

  revalidatePath("/recepcao/autorizacoes");
  const patients = new Set(inserts.map((i) => i.patient_insurance_id)).size;
  return { success: true, prepared: inserts.length, patients };
}

// ---------------------------------------------------------------- saúde do robô

/** Último sinal do robô e situação dos últimos pedidos — o aviso da tela consulta a cada minuto. */
export async function getRobotHealth(): Promise<{ success: true; lastSeenAt: string | null; recentStatuses: string[]; lastError: string | null } | Fail> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const [{ data: agents }, { data: jobs }] = await Promise.all([
    supabase.from("portal_robot_agents").select("last_seen_at").eq("active", true),
    supabase
      .from("portal_robot_jobs")
      .select("status, error")
      .in("status", ["enviado", "simulado", "erro", "verificar", "cancelado"])
      .is("payload->lookup_only", null)
      // Cobrança tem a tela própria no faturamento (e "falta executar" não é defeito do robô).
      .neq("portal", "conecta_iasep_cobranca")
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(5),
  ]);
  const seen = ((agents ?? []) as { last_seen_at: string | null }[])
    .map((a) => a.last_seen_at)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1) ?? null;
  const list = ((jobs ?? []) as { status: string; error: string | null }[]).filter((j) => j.status !== "cancelado");
  return { success: true, lastSeenAt: seen, recentStatuses: list.map((j) => j.status), lastError: list.find((j) => j.status === "erro")?.error ?? null };
}
