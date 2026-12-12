"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { sanitizeFileName } from "@/lib/file-name";
import { sniffAllowed } from "@/lib/upload-bytes";
import { DOCUMENTS_BUCKET, robotAdmin, type PortalRobotJobRow } from "@/lib/portal-robot";
import {
  canCancel,
  fillProcedureDescriptions,
  isAgentOnline,
  laudoMimeFromPath,
  mergeProcedures,
  normalizeRequest,
  withNewerRequests,
  monthRange,
  OPEN_STATUSES,
  pendingWasSent,
  robotPortalForInsurer,
  suggestedReferenceMonth,
  type PortalRobotPayload,
  type PortalRobotProfessional,
  type PortalRobotRequestInput,
  type PortalRobotTarget,
  type SentJobRef,
} from "@/lib/portal-robot-pure";

/**
 * Etapa 2 pelo robô: em vez de sair do sistema para preencher o portal do plano,
 * a recepção pede o envio aqui, um agente instalado no computador da clínica
 * preenche o portal e para no resumo, e a recepção confirma na própria tela.
 * Tudo com o client de sessão (RLS de portal_robot_jobs: recepção/supervisor/
 * gestor da clínica); o service role só assina o link do print. Ver
 * docs/portal-robot.md.
 */

type Fail = { success: false; error: string };

export type PortalRobotJobView = {
  id: string;
  mode: "simular" | "autorizar";
  status: PortalRobotJobRow["status"];
  step: number;
  stepLabel: string | null;
  payload: PortalRobotPayload;
  portalSummary: Record<string, unknown> | null;
  result: PortalRobotJobRow["result"];
  error: string | null;
  requestedAt: string;
  finishedAt: string | null;
  screenshotUrl: string | null;
};

export type PortalRobotState = { job: PortalRobotJobView | null; agentOnline: boolean };

export type PortalRobotFormDefaults = {
  patientName: string | null;
  cardNumber: string;
  cid: string;
  referenceMonth: string;
  files: { id: string; name: string; detectedType: string | null }[];
  suggestedFileId: string | null;
  professionals: (PortalRobotProfessional & { id: string })[];
  /** Último pedido deste contato/guia ou, se não houver, do paciente (mês seguinte vem pronto). */
  previous: PortalRobotPayload | null;
  /** Terapias da guia em renovação, quando o paciente nunca passou pelo robô. */
  fallbackProcedures: PortalRobotPayload["procedures"];
  /** Médico solicitante definido para o paciente em Autorizações (vence o do último pedido). */
  patientProfessionalId: string | null;
  /** Terapias da tabela do plano (código → nome): lista para escolher no formulário. */
  therapyNames: Record<string, string>;
  /** Formulário salvo sem enviar ("Salvar sem enviar"): quando existe, vence todo o resto. */
  saved: PortalRobotSavedForm | null;
  /** O paciente pode guardar rascunho (há paciente e a coluna existe no banco). */
  canSave: boolean;
};

export type PortalRobotSavedForm = PortalRobotRequestInput & { savedAt: string };

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Tabelas novas ainda fora dos tipos gerados (mesmo cast de lib/reception-queue.ts).
  return { db: supabase as unknown as SupabaseClient, user };
}

function refresh() {
  revalidatePath("/recepcao/autorizacoes");
  revalidatePath("/recepcao/fila");
  revalidatePath("/recepcao/pacientes/pendencias");
  revalidatePath("/recepcao/pacientes");
}

async function toView(job: PortalRobotJobRow | null): Promise<PortalRobotJobView | null> {
  if (!job) return null;
  let screenshotUrl: string | null = null;
  if (job.screenshot_path) {
    const { data } = await robotAdmin().storage.from(DOCUMENTS_BUCKET).createSignedUrl(job.screenshot_path, 600);
    screenshotUrl = data?.signedUrl ?? null;
  }
  return {
    id: job.id,
    mode: job.mode,
    status: job.status,
    step: job.step,
    stepLabel: job.step_label,
    payload: job.payload,
    portalSummary: job.portal_summary,
    result: job.result,
    error: job.error,
    requestedAt: job.requested_at,
    finishedAt: job.finished_at,
    screenshotUrl,
  };
}

// ---------------------------------------------------------------- alvo do pedido
//
// O pedido do robô nasce de um contato novo (etapa 2 de Autorizações) ou de uma
// guia em renovação (linha "pendente" em `authorizations`, criada pelo "Pedir
// renovação"). Este bloco traduz os dois para o que o formulário precisa.

type LaudoFile = { id: string; name: string; detectedType: string | null; storagePath: string; mimeType: string };

type TargetContext = {
  clinicId: string;
  patientId: string | null;
  patientName: string | null;
  cardNumber: string;
  cid: string;
  /** Por que não dá para pedir agora (guia já enviada, renovação já respondida…). */
  blocked: string | null;
  /** Terapias sugeridas quando o paciente nunca passou pelo robô. */
  fallbackProcedures: PortalRobotPayload["procedures"];
  /** Terapias pedidas e ainda sem resposta (renovação ou terapia nova): entram no formulário mesmo com pedido anterior. */
  requestedProcedures: PortalRobotPayload["procedures"];
  requestedSince: Record<string, string>;
  /** Carteirinha do plano do robô (patient_insurance), onde as guias pedidas são gravadas. */
  planId: string | null;
  /** Códigos já enviados ao plano e sem resposta (fora de um pedido novo). */
  waiting: string[];
};

const TARGET_LABEL = { draft: "contato", authorization: "guia", patient: "paciente" } as const;
const NOT_FOUND = { draft: "Contato não encontrado.", authorization: "Guia não encontrada.", patient: "Paciente não encontrado." } as const;

/** PostgREST quando a coluna não existe no banco (migration ainda não aplicada). */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST204" || error.code === "42703" || /column .* does not exist|Could not find the '.*' column/i.test(error.message ?? "");
}

function digits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

async function loadTarget(db: SupabaseClient, target: PortalRobotTarget): Promise<TargetContext | null> {
  if (target.kind === "draft") {
    const { data: draft } = await db
      .from("registration_drafts")
      .select("id, clinic_id, patient_id, extracted, guide_sent_at, plan_authorized_at, authorization_waived")
      .eq("id", target.id)
      .maybeSingle();
    if (!draft) return null;
    const extracted = (draft.extracted ?? {}) as {
      patient?: { full_name?: string | null; cid?: string | null };
      insurance?: { card_number?: string | null };
    };
    let patientName = extracted.patient?.full_name ?? null;
    let cardNumber = extracted.insurance?.card_number ?? "";
    let cid = extracted.patient?.cid ?? "";
    if (draft.patient_id) {
      const [{ data: patient }, { data: plans }] = await Promise.all([
        db.from("patients").select("full_name, cid").eq("id", draft.patient_id).maybeSingle(),
        db.from("patient_insurance").select("card_number").eq("patient_id", draft.patient_id).eq("is_private", false),
      ]);
      patientName = (patient as { full_name?: string } | null)?.full_name ?? patientName;
      // CID do cadastro quando a IA não leu nenhum dos documentos.
      if (!cid) cid = (patient as { cid?: string | null } | null)?.cid ?? "";
      const card = (plans ?? []).map((p: { card_number: string | null }) => p.card_number).find(Boolean);
      if (card) cardNumber = card;
    }
    return {
      clinicId: draft.clinic_id,
      patientId: draft.patient_id ?? null,
      patientName,
      cardNumber: digits(cardNumber),
      cid: cid.toUpperCase(),
      // Prevenção de duplicidade (AGENTS.md §3): guia já enviada/autorizada não gera outro envio.
      blocked:
        draft.guide_sent_at || draft.plan_authorized_at || draft.authorization_waived
          ? "A guia deste contato já foi enviada ou autorizada. Desfaça a etapa antes de enviar de novo."
          : null,
      fallbackProcedures: [],
      requestedProcedures: [],
      requestedSince: {},
      planId: null,
      waiting: [],
    };
  }

  if (target.kind === "patient") {
    const [{ data: patient }, { data: plans }] = await Promise.all([
      db.from("patients").select("id, full_name, cid, clinic_id").eq("id", target.id).maybeSingle(),
      db.from("patient_insurance").select("id, card_number, insurers(name)").eq("patient_id", target.id).eq("is_private", false),
    ]);
    if (!patient) return null;
    const plan = ((plans ?? []) as { id: string; card_number: string | null; insurers: { name: string } | { name: string }[] | null }[]).find((p) =>
      robotPortalForInsurer(Array.isArray(p.insurers) ? p.insurers[0]?.name : p.insurers?.name),
    );
    const { all: fallbackProcedures, requested: requestedProcedures, requestedSince, waiting } = await patientProcedures(db, patient.id, {
      code: "",
      quantity: 0,
    });
    return {
      clinicId: patient.clinic_id,
      patientId: patient.id,
      patientName: patient.full_name ?? null,
      cardNumber: digits(plan?.card_number),
      cid: String(patient.cid ?? "").toUpperCase(),
      blocked: plan ? null : "Paciente sem carteirinha do plano do robô. Cadastre a carteirinha na ficha.",
      fallbackProcedures,
      requestedProcedures,
      requestedSince,
      planId: plan?.id ?? null,
      waiting,
    };
  }

  const { data: auth } = await db
    .from("authorizations")
    .select("id, status, procedure_code, sessions_authorized, patient_insurance_id, previous_authorization_id")
    .eq("id", target.id)
    .maybeSingle();
  if (!auth) return null;
  const { data: plan } = await db
    .from("patient_insurance")
    .select("card_number, patient_id")
    .eq("id", auth.patient_insurance_id)
    .maybeSingle();
  if (!plan) return null;
  const { data: patient } = await db
    .from("patients")
    .select("id, full_name, cid, clinic_id")
    .eq("id", plan.patient_id)
    .maybeSingle();
  if (!patient) return null;

  let blocked: string | null = null;
  // Pendente com guia anterior = renovação; sem guia anterior = terapia nova pedida em Autorizações.
  if (auth.status !== "pendente") {
    blocked = "O robô envia só pedidos (renovação ou terapia nova) ainda sem resposta do plano.";
  } else {
    // Mesma regra dos contatos: depois de enviada ao plano, não manda de novo.
    const { data: sent } = await db
      .from("portal_robot_jobs")
      .select("id")
      .eq("authorization_id", target.id)
      .in("status", ["enviado", "verificar"])
      .limit(1);
    if (sent && sent.length > 0) blocked = "Este pedido já foi enviado ao plano pelo robô.";
  }

  const { all: fallbackProcedures, requested: requestedProcedures, requestedSince, waiting } = await patientProcedures(db, patient.id, {
    code: digits(auth.procedure_code),
    quantity: Number(auth.sessions_authorized) || 1,
  });
  return {
    clinicId: patient.clinic_id,
    patientId: patient.id,
    patientName: patient.full_name ?? null,
    cardNumber: digits(plan.card_number),
    cid: String(patient.cid ?? "").toUpperCase(),
    blocked,
    fallbackProcedures,
    requestedProcedures,
    requestedSince,
    planId: auth.patient_insurance_id,
    waiting,
  };
}

/**
 * Terapias que o paciente tem autorizadas no CRM (guias ativas e renovações
 * pedidas), uma linha por código — uma guia SP/SADT pode levar várias juntas.
 * A guia que está sendo renovada vem primeiro, com as sessões pedidas nela.
 */
async function patientProcedures(
  db: SupabaseClient,
  patientId: string,
  current: { code: string; quantity: number },
): Promise<{
  all: PortalRobotPayload["procedures"];
  requested: PortalRobotPayload["procedures"];
  requestedSince: Record<string, string>;
  /** Terapias enviadas ao plano e sem resposta: ficam fora do formulário de um pedido novo. */
  waiting: string[];
}> {
  const byCode = new Map<string, PortalRobotPayload["procedures"][number]>();
  const requested = new Map<string, PortalRobotPayload["procedures"][number]>();
  // Quando cada terapia foi pedida: a pedida depois de um rascunho salvo entra nele.
  const requestedSince: Record<string, string> = {};
  if (current.code) {
    const row = { code: current.code, description: "", quantity: current.quantity };
    byCode.set(current.code, row);
    requested.set(current.code, row);
  }

  const { data: plans } = await db.from("patient_insurance").select("id").eq("patient_id", patientId).eq("is_private", false);
  const planIds = (plans ?? []).map((p: { id: string }) => p.id);
  if (planIds.length === 0) return { all: [...byCode.values()], requested: [...requested.values()], requestedSince: {}, waiting: [] };

  const [{ data: auths }, sentJobs] = await Promise.all([
    db
      .from("authorizations")
      .select("id, procedure_code, sessions_authorized, status, created_at")
      .in("patient_insurance_id", planIds)
      .in("status", ["pendente", "ativa"])
      .order("created_at", { ascending: false }),
    sentRobotJobs(db, patientId),
  ]);
  // Renovação pedida ("pendente") tem as sessões novas; vale mais que a guia ativa do mesmo código.
  // Pedida e já enviada ao plano (espera resposta): não volta para um pedido novo.
  const all = (auths ?? []) as { id: string; procedure_code: string; sessions_authorized: number; status: string; created_at: string }[];
  const isWaiting = (a: (typeof all)[number]) =>
    a.status === "pendente" && pendingWasSent({ id: a.id, code: a.procedure_code, createdAt: a.created_at }, sentJobs);
  const waiting = [...new Set(all.filter(isWaiting).map((a) => digits(a.procedure_code)))];
  const rows = all
    .filter((a) => !isWaiting(a) && !waiting.includes(digits(a.procedure_code)))
    .sort(
    (a, b) => Number(b.status === "pendente") - Number(a.status === "pendente"),
  );
  for (const a of rows) {
    const code = digits(a.procedure_code);
    if (!code) continue;
    const row = { code, description: "", quantity: Number(a.sessions_authorized) || 1 };
    if (a.status === "pendente" && !requested.has(code)) requested.set(code, row);
    if (a.status === "pendente") requestedSince[code] ??= a.created_at;
    if (!byCode.has(code)) byCode.set(code, row);
  }
  for (const code of waiting) {
    byCode.delete(code);
    requested.delete(code);
  }
  return { all: [...byCode.values()], requested: [...requested.values()], requestedSince, waiting };
}

/** Pedidos do robô do paciente que chegaram ao plano (enviado ou a conferir). */
async function sentRobotJobs(db: SupabaseClient, patientId: string): Promise<SentJobRef[]> {
  const { data, error } = await db
    .from("portal_robot_jobs")
    .select("authorization_id, requested_at, procedures:payload->procedures")
    .eq("patient_id", patientId)
    .in("status", ["enviado", "verificar"]);
  if (error) return [];
  return ((data ?? []) as { authorization_id: string | null; requested_at: string; procedures: { code?: string }[] | null }[]).map((j) => ({
    authorizationId: j.authorization_id,
    requestedAt: j.requested_at,
    procedureCodes: (Array.isArray(j.procedures) ? j.procedures : []).map((p) => digits(p?.code)).filter(Boolean),
  }));
}

/**
 * O formulário do robô é o pedido: cada terapia dele vira (ou atualiza) uma guia "pendente"
 * no plano do paciente — renovação quando já há guia daquele código, terapia nova quando não.
 * Terapia já enviada ao plano e sem resposta não entra de novo (AGENTS.md §3).
 * Devolve o id da primeira pendente (o pedido do robô aponta para ela).
 */
async function ensurePendingRows(
  db: SupabaseClient,
  ctx: TargetContext,
  procedures: { code: string; quantity: number }[],
  referenceMonth: string,
): Promise<{ ok: true; firstId: string } | { ok: false; error: string }> {
  if (!ctx.planId || !ctx.patientId) return { ok: false, error: "Paciente sem carteirinha do plano do robô. Cadastre a carteirinha na ficha." };
  const [{ data: guides }, sentJobs] = await Promise.all([
    db
      .from("authorizations")
      .select("id, procedure_code, status, created_at")
      .eq("patient_insurance_id", ctx.planId)
      .order("created_at", { ascending: false }),
    sentRobotJobs(db, ctx.patientId),
  ]);
  const rows = (guides ?? []) as { id: string; procedure_code: string; status: string; created_at: string }[];
  const period = monthRange(referenceMonth);
  let firstId: string | null = null;
  for (const proc of procedures) {
    const code = digits(proc.code);
    const same = rows.filter((g) => digits(g.procedure_code) === code);
    const pending = same.filter((g) => g.status === "pendente");
    if (pending.some((g) => pendingWasSent({ id: g.id, code, createdAt: g.created_at }, sentJobs))) {
      return { ok: false, error: `A terapia ${code} já foi enviada ao plano e espera resposta. Tire do formulário.` };
    }
    const open = pending[0];
    if (open) {
      await db.from("authorizations").update({ sessions_authorized: proc.quantity, valid_from: period.from, valid_to: period.to }).eq("id", open.id);
      firstId ??= open.id;
      continue;
    }
    const previous = same.find((g) => g.status === "ativa" || g.status === "vencida" || g.status === "esgotada");
    const { data: created, error } = await db
      .from("authorizations")
      .insert({
        patient_insurance_id: ctx.planId,
        procedure_code: code,
        sessions_authorized: proc.quantity,
        valid_from: period.from,
        valid_to: period.to,
        status: "pendente",
        requested_at: new Date().toISOString(),
        previous_authorization_id: previous?.id ?? null,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, error: "Não foi possível registrar as terapias do pedido. Tente de novo." };
    firstId ??= created.id;
  }
  return firstId ? { ok: true, firstId } : { ok: false, error: "Coloque ao menos uma terapia no pedido." };
}

/** Arquivos que podem ir como laudo: os do contato (WhatsApp) ou os documentos do paciente. */
async function listLaudoFiles(db: SupabaseClient, target: PortalRobotTarget, ctx: TargetContext): Promise<LaudoFile[]> {
  if (target.kind === "draft") {
    const { data } = await db
      .from("registration_draft_files")
      .select("id, original_name, detected_type, mime_type, storage_path")
      .eq("draft_id", target.id)
      .order("created_at");
    return (data ?? [])
      .filter((f: { mime_type: string }) => /pdf|jpe?g|png/i.test(f.mime_type))
      .map((f: { id: string; original_name: string | null; detected_type: string | null; mime_type: string; storage_path: string }) => ({
        id: f.id,
        name: f.original_name ?? "arquivo",
        detectedType: f.detected_type,
        storagePath: f.storage_path,
        mimeType: f.mime_type,
      }));
  }
  if (!ctx.patientId) return [];
  const { data } = await db
    .from("documents")
    .select("id, category, storage_path, uploaded_at")
    .eq("patient_id", ctx.patientId)
    .order("uploaded_at", { ascending: false });
  const files: LaudoFile[] = [];
  for (const d of (data ?? []) as { id: string; category: string; storage_path: string; uploaded_at: string }[]) {
    const mimeType = laudoMimeFromPath(d.storage_path);
    if (!mimeType) continue;
    const day = d.uploaded_at.slice(0, 10).split("-").reverse().join("/");
    files.push({
      id: d.id,
      name: `${d.storage_path.split("/").pop() ?? "arquivo"} · ${day}`,
      detectedType: d.category,
      storagePath: d.storage_path,
      mimeType,
    });
  }
  return files;
}

async function lastPayload(db: SupabaseClient, target: PortalRobotTarget, patientId: string | null): Promise<PortalRobotPayload | null> {
  if (target.kind !== "patient") {
    const column = target.kind === "draft" ? "draft_id" : "authorization_id";
    const { data: own } = await db
      .from("portal_robot_jobs")
      .select("payload")
      .eq(column, target.id)
      // Busca da guia TISS de guia antiga (lookup_only) não é pedido: não serve de modelo.
      .is("payload->lookup_only", null)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (own) return (own as { payload: PortalRobotPayload }).payload;
  }
  if (!patientId) return null;
  // Mês seguinte: o último pedido do paciente (médico, CID, terapias) vem pronto.
  const { data: last } = await db
    .from("portal_robot_jobs")
    .select("payload")
    .eq("patient_id", patientId)
    .is("payload->lookup_only", null)
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (last as { payload: PortalRobotPayload } | null)?.payload ?? null;
}

/** Estado do robô no cartão — a tela consulta a cada poucos segundos enquanto há pedido em curso. */
export async function getPortalRobotState(target: PortalRobotTarget): Promise<{ success: true; state: PortalRobotState } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const column = target.kind === "draft" ? "draft_id" : target.kind === "patient" ? "patient_id" : "authorization_id";
  const [{ data: job }, { data: agents }] = await Promise.all([
    db
      .from("portal_robot_jobs")
      .select("*")
      .eq(column, target.id)
      .is("payload->lookup_only", null)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from("portal_robot_agents").select("last_seen_at").eq("active", true),
  ]);
  const now = new Date();
  return {
    success: true,
    state: {
      job: await toView((job as PortalRobotJobRow | null) ?? null),
      agentOnline: (agents ?? []).some((a: { last_seen_at: string | null }) => isAgentOnline(a.last_seen_at, now)),
    },
  };
}

/** Pré-preenche o formulário "Enviar pelo robô" com o que o sistema já sabe. */
/** Médico do paciente (patients.portal_robot_professional_id). Banco sem a coluna: segue sem ele. */
async function patientProfessional(db: SupabaseClient, patientId: string | null): Promise<string | null> {
  if (!patientId) return null;
  const { data, error } = await db.from("patients").select("portal_robot_professional_id").eq("id", patientId).maybeSingle();
  if (error) return null;
  return (data as { portal_robot_professional_id?: string | null } | null)?.portal_robot_professional_id ?? null;
}

/** Rascunho do formulário guardado no paciente. `available` falso: banco sem a coluna (ou sem paciente). */
async function savedForm(db: SupabaseClient, patientId: string | null): Promise<{ saved: PortalRobotSavedForm | null; available: boolean }> {
  if (!patientId) return { saved: null, available: false };
  const { data, error } = await db.from("patients").select("portal_robot_form_draft").eq("id", patientId).maybeSingle();
  if (error) return { saved: null, available: !isMissingColumn(error) };
  const draft = (data as { portal_robot_form_draft?: PortalRobotSavedForm | null } | null)?.portal_robot_form_draft ?? null;
  return { saved: draft && Array.isArray(draft.procedures) ? draft : null, available: true };
}

/**
 * Nome de cada terapia na tabela de preços do plano do robô (código → nome).
 * A tabela de preços só é legível (RLS) por gestor e faturamento; a recepção precisa só de código e
 * nome para escolher a terapia. Por isso lê pelo servidor com a chave de serviço, presa à clínica e
 * sem valores.
 */
async function robotTherapyNames(clinicId: string): Promise<Record<string, string>> {
  const { data } = await robotAdmin()
    .from("insurer_price_tables")
    .select("procedure_code, procedure_name, insurers!inner(name, clinic_id)")
    .eq("insurers.clinic_id", clinicId);
  const names: Record<string, string> = {};
  for (const row of (data ?? []) as { procedure_code: string; procedure_name: string | null; insurers: { name: string } | { name: string }[] | null }[]) {
    const insurer = Array.isArray(row.insurers) ? row.insurers[0]?.name : row.insurers?.name;
    if (row.procedure_name && robotPortalForInsurer(insurer)) names[row.procedure_code] ??= row.procedure_name;
  }
  return names;
}

export async function getPortalRobotFormDefaults(target: PortalRobotTarget): Promise<{ success: true; defaults: PortalRobotFormDefaults } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const ctx = await loadTarget(db, target);
  if (!ctx) return { success: false, error: NOT_FOUND[target.kind] };

  const [files, { data: professionals }, previous, patientProfessionalId, names, draft] = await Promise.all([
    listLaudoFiles(db, target, ctx),
    db.from("portal_robot_professionals").select("id, name, council, register, uf, cbo").eq("active", true).order("name"),
    lastPayload(db, target, ctx.patientId),
    patientProfessional(db, ctx.patientId),
    robotTherapyNames(ctx.clinicId),
    savedForm(db, ctx.patientId),
  ]);
  // Terapia enviada ao plano e ainda sem resposta não entra de novo num pedido.
  const notWaiting = <T extends { code: string }>(list: T[]) => list.filter((p) => !ctx.waiting.includes(digits(p.code)));
  const merged = previous
    ? { ...previous, procedures: notWaiting(ctx.requestedProcedures.length > 0 ? mergeProcedures(previous.procedures, ctx.requestedProcedures) : previous.procedures) }
    : null;

  // O laudo/pedido médico é o anexo que o plano exige; o mais recente primeiro.
  const preferred = files.find((f) => f.detectedType === "pedido_medico") ?? files.find((f) => f.detectedType === "laudo") ?? null;

  return {
    success: true,
    defaults: {
      patientName: ctx.patientName,
      cardNumber: ctx.cardNumber,
      cid: ctx.cid,
      referenceMonth: suggestedReferenceMonth(new Date(), CLINIC_TIMEZONE),
      files: files.map((f) => ({ id: f.id, name: f.name, detectedType: f.detectedType })),
      suggestedFileId: preferred?.id ?? null,
      professionals: (professionals ?? []) as PortalRobotFormDefaults["professionals"],
      // Último pedido do paciente + o que foi pedido agora (renovação ou terapia nova adicionada em Autorizações).
      // Descrição vazia vem da tabela do plano, para a recepção não digitar.
      previous: merged ? { ...merged, procedures: fillProcedureDescriptions(merged.procedures, names) } : null,
      fallbackProcedures: fillProcedureDescriptions(ctx.fallbackProcedures, names),
      patientProfessionalId,
      therapyNames: Object.fromEntries(Object.entries(names).map(([code, name]) => [digits(code), name])),
      // Rascunho salvo + terapias pedidas depois dele (ex.: Nutrição adicionada depois de salvar).
      saved: draft.saved
        ? {
            ...draft.saved,
            procedures: fillProcedureDescriptions(
              notWaiting(withNewerRequests(draft.saved.procedures, ctx.requestedProcedures, ctx.requestedSince, draft.saved.savedAt)).map((p) => ({
                ...p,
                quantity: String(p.quantity),
              })),
              names,
            ),
          }
        : null,
      canSave: draft.available,
    },
  };
}

// O portal Conecta aceita PDF ou imagem JPG/PNG no anexo.
const LAUDO_MIMES: ReadonlySet<string> = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_LAUDO_BYTES = 20 * 1024 * 1024;

/**
 * Laudo enviado do computador da recepção, para quando o arquivo certo não
 * está no sistema. Contato novo: vira um arquivo do contato
 * (registration_draft_files, mesma pasta dos que chegam pelo WhatsApp).
 * Renovação: vira um documento do paciente (documents, categoria "laudo"),
 * que fica na ficha e serve para os meses seguintes.
 */
export async function uploadPortalRobotLaudo(
  target: PortalRobotTarget,
  formData: FormData,
): Promise<{ success: true; file: { id: string; name: string; detectedType: string } } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { success: false, error: "Escolha um arquivo." };
  if (file.size > MAX_LAUDO_BYTES) return { success: false, error: "Arquivo grande demais (máximo 20 MB)." };

  // RLS: só enxerga o contato/guia quem pode trabalhar nele.
  const ctx = await loadTarget(db, target);
  if (!ctx) return { success: false, error: NOT_FOUND[target.kind] };

  // Tipo real pelos bytes, não pelo nome/`file.type` que vêm do navegador.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffAllowed(bytes, LAUDO_MIMES);
  if (!sniffed) return { success: false, error: "O portal só aceita PDF, JPG ou PNG." };
  const name = sanitizeFileName(file.name, { ext: sniffed.ext, fallback: "laudo" });
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const admin = robotAdmin();

  if (target.kind !== "draft") {
    if (!ctx.patientId) return { success: false, error: "Paciente não encontrado." };
    // Mesmo fluxo do upload de documentos da ficha (documents-actions.ts): insert
    // com o client de sessão (a RLS de documents é o portão), depois o arquivo.
    const documentId = randomUUID();
    const storagePath = `${ctx.patientId}/${documentId}/${name}`;
    const { error: insertError } = await db.from("documents").insert({
      id: documentId,
      patient_id: ctx.patientId,
      category: "laudo",
      storage_path: storagePath,
      uploaded_by: user.id,
      content_sha256: sha256,
    });
    if (insertError) return { success: false, error: "Você não tem permissão para anexar documentos a este paciente." };
    const { error: uploadError } = await admin.storage
      .from(DOCUMENTS_BUCKET)
      .upload(storagePath, bytes, { contentType: sniffed.mime, upsert: false });
    if (uploadError) {
      await admin.from("documents").delete().eq("id", documentId);
      return { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." };
    }
    revalidatePath(`/recepcao/pacientes/${ctx.patientId}`);
    const day = new Date().toISOString().slice(0, 10).split("-").reverse().join("/");
    return { success: true, file: { id: documentId, name: `${name} · ${day}`, detectedType: "laudo" } };
  }

  const storagePath = `drafts/${target.id}/laudo-recepcao-${Date.now()}.${sniffed.ext}`;
  const { error: uploadError } = await admin.storage
    .from(DOCUMENTS_BUCKET)
    .upload(storagePath, bytes, { contentType: sniffed.mime, upsert: false });
  if (uploadError) return { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." };

  const { data: row, error: insertError } = await admin
    .from("registration_draft_files")
    .insert({
      draft_id: target.id,
      storage_path: storagePath,
      mime_type: sniffed.mime,
      size_bytes: bytes.byteLength,
      original_name: name,
      detected_type: "laudo",
      content_sha256: sha256,
    })
    .select("id")
    .single();
  if (insertError || !row) {
    await admin.storage.from(DOCUMENTS_BUCKET).remove([storagePath]);
    return { success: false, error: "Não foi possível salvar o arquivo. Tente de novo." };
  }

  refresh();
  return { success: true, file: { id: (row as { id: string }).id, name, detectedType: "laudo" } };
}

/** Coloca o pedido na fila do robô. Um pedido em aberto por contato/guia (índice único no banco). */
/**
 * "Salvar sem enviar": guarda o formulário como está, sem validar (pode estar
 * incompleto), para a recepção continuar depois. Nada vai para o robô nem ao plano.
 */
export async function savePortalRobotDraft(target: PortalRobotTarget, input: PortalRobotRequestInput): Promise<{ success: true; savedAt: string } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };
  const ctx = await loadTarget(db, target);
  if (!ctx) return { success: false, error: NOT_FOUND[target.kind] };
  if (!ctx.patientId) return { success: false, error: "Este contato ainda não tem paciente cadastrado para guardar o rascunho." };

  const text = (v: unknown, max = 200) => String(v ?? "").slice(0, max);
  const savedAt = new Date().toISOString();
  const draft: PortalRobotSavedForm = {
    mode: input.mode === "simular" ? "simular" : "autorizar",
    cardNumber: text(input.cardNumber, 40),
    cid: text(input.cid, 20),
    referenceMonth: text(input.referenceMonth, 7),
    observation: text(input.observation, 500),
    professional: {
      name: text(input.professional?.name),
      council: text(input.professional?.council, 10),
      register: text(input.professional?.register, 20),
      uf: text(input.professional?.uf, 2),
      cbo: text(input.professional?.cbo, 10),
    },
    procedures: (input.procedures ?? []).slice(0, 20).map((p) => ({
      code: text(p.code, 20),
      description: text(p.description),
      quantity: text(p.quantity, 4),
    })),
    laudoFileId: text(input.laudoFileId, 64),
    extraFileIds: (input.extraFileIds ?? []).slice(0, 10).map((id) => text(id, 64) ?? "").filter(Boolean),
    savedAt,
  };
  const { error } = await db.from("patients").update({ portal_robot_form_draft: draft }).eq("id", ctx.patientId);
  if (error && isMissingColumn(error)) {
    return { success: false, error: "Salvar sem enviar ainda não foi ativado no banco (falta a migration 20261208130000_patients_robot_form_draft). Avise o responsável pelo sistema." };
  }
  if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };
  return { success: true, savedAt };
}

export async function requestPortalRobot(target: PortalRobotTarget, input: PortalRobotRequestInput): Promise<{ success: true } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const parsed = normalizeRequest(input);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const req = parsed.value;

  const ctx = await loadTarget(db, target);
  if (!ctx) return { success: false, error: NOT_FOUND[target.kind] };
  if (ctx.blocked) return { success: false, error: ctx.blocked };

  const files = await listLaudoFiles(db, target, ctx);
  const file = files.find((f) => f.id === req.laudoFileId);
  if (!file) return { success: false, error: `O arquivo do laudo não pertence a este ${TARGET_LABEL[target.kind]}.` };
  const extras = req.extraFileIds.map((id) => files.find((f) => f.id === id));
  if (extras.some((f) => !f)) return { success: false, error: `Um dos anexos não pertence a este ${TARGET_LABEL[target.kind]}. Escolha de novo.` };

  const payload: PortalRobotPayload = {
    patient_name: ctx.patientName,
    card_number: req.card_number,
    cid: req.cid,
    reference_month: req.reference_month,
    observation: req.observation,
    professional: req.professional,
    procedures: req.procedures,
    laudo: { file_id: file.id, storage_path: file.storagePath, name: file.name, mime_type: file.mimeType },
    ...(extras.length > 0
      ? { extra_attachments: extras.map((f) => ({ file_id: f!.id, storage_path: f!.storagePath, name: f!.name, mime_type: f!.mimeType })) }
      : {}),
  };

  // Autorizações: as terapias do formulário são o pedido (viram guias pendentes do paciente).
  let authorizationId: string | null = target.kind === "authorization" ? target.id : null;
  if (target.kind !== "draft") {
    const ensured = await ensurePendingRows(db, ctx, req.procedures, req.reference_month);
    if (!ensured.ok) return { success: false, error: ensured.error };
    authorizationId ??= ensured.firstId;
  }

  const base = { clinic_id: ctx.clinicId, mode: req.mode, payload, requested_by: user.id };
  let { error } = await db.from("portal_robot_jobs").insert({
    ...base,
    draft_id: target.kind === "draft" ? target.id : null,
    authorization_id: authorizationId,
    patient_id: ctx.patientId,
  });
  // Banco sem a migration 20261111120000_portal_robot_renewals (colunas
  // authorization_id/patient_id): o contato novo continua funcionando como antes.
  if (error && isMissingColumn(error)) {
    if (target.kind !== "draft") {
      return { success: false, error: "O robô na renovação ainda não foi ativado no banco (falta a migration 20261111120000_portal_robot_renewals). Avise o responsável pelo sistema." };
    }
    ({ error } = await db.from("portal_robot_jobs").insert({ ...base, draft_id: target.id }));
  }
  if (error) {
    console.error("[portal-robot] falha ao enfileirar", error.code, error.message);
    if (error.code === "23505") {
      return { success: false, error: `Já existe um pedido em andamento no robô para este ${TARGET_LABEL[target.kind]}.` };
    }
    return { success: false, error: "Não foi possível colocar o pedido na fila do robô. Tente de novo." };
  }

  // Médico solicitante fica guardado para os próximos pedidos (sem bloquear o envio se falhar).
  const { data: savedProf } = await db
    .from("portal_robot_professionals")
    .upsert({ clinic_id: ctx.clinicId, ...req.professional, active: true }, { onConflict: "clinic_id,council,register" })
    .select("id")
    .maybeSingle();
  // Pedido na fila: o rascunho salvo já foi usado (banco sem a coluna: ignora).
  if (ctx.patientId) await db.from("patients").update({ portal_robot_form_draft: null }).eq("id", ctx.patientId);

  // Paciente ainda sem médico definido: o deste pedido passa a ser o dele (banco sem a coluna: ignora).
  if (ctx.patientId && savedProf?.id) {
    await db
      .from("patients")
      .update({ portal_robot_professional_id: savedProf.id })
      .eq("id", ctx.patientId)
      .is("portal_robot_professional_id", null);
  }

  refresh();
  return { success: true };
}

/** A recepção conferiu o resumo (no portal e na tela) e libera o clique em Autorizar. */
export async function confirmPortalRobot(jobId: string): Promise<{ success: true } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const { data, error } = await db
    .from("portal_robot_jobs")
    .update({ status: "confirmado", confirmed_by: user.id, confirmed_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("status", "aguardando_confirmacao")
    .eq("mode", "autorizar")
    .select("id");
  if (error || !data || data.length === 0) {
    return { success: false, error: "Este pedido não está mais esperando confirmação. Atualize a tela." };
  }
  refresh();
  return { success: true };
}

/** Cancela antes da confirmação (depois dela o robô pode já estar clicando em Autorizar). */
export async function cancelPortalRobot(jobId: string): Promise<{ success: true } | Fail> {
  const { db, user } = await session();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const { data: job } = await db.from("portal_robot_jobs").select("id, status").eq("id", jobId).maybeSingle();
  if (!job) return { success: false, error: "Pedido não encontrado." };
  if (!canCancel(job.status)) return { success: false, error: "Depois da confirmação não dá para cancelar — o robô já está enviando." };

  const { data, error } = await db
    .from("portal_robot_jobs")
    .update({ status: "cancelado", finished_at: new Date().toISOString(), error: "Cancelado pela recepção." })
    .eq("id", jobId)
    .in("status", OPEN_STATUSES.filter((s) => s !== "confirmado"))
    .select("id");
  if (error || !data || data.length === 0) return { success: false, error: "Não foi possível cancelar. Atualize a tela." };
  refresh();
  return { success: true };
}
