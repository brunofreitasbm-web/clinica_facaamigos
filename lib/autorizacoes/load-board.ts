// lib/autorizacoes/load-board.ts
//
// Dados da área Autorizações (app/recepcao/autorizacoes): pacientes dos planos
// que o robô atende (lib/portal-robot-pure.ts, ROBOT_PORTALS), as guias de cada
// um e os pedidos do robô. A regra de situação fica em board-pure.ts.
//
// Desempenho (AGENTS.md §6): 2 idas em sequência (planos → carteirinhas) e o
// resto em paralelo; só as colunas usadas; listas grandes de ids em lotes.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { robotAdmin } from "@/lib/portal-robot";
import { isAgentOnline, robotPortalForInsurer, type PlanCheck, type PortalRobotStatus } from "@/lib/portal-robot-pure";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { buildBoardItem, type BoardGuide, type BoardItem, type BoardRobotJob } from "./board-pure";

type Db = SupabaseClient;

const CHUNK = 150;
/** Guias encerradas há mais tempo que isso não mudam a situação de hoje. */
const HISTORY_DAYS = 180;
const INACTIVE_PATIENT = ["alta", "evadido", "arquivado"];

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

/** `.in()` em lotes, em paralelo; erro num lote vira lista vazia (a tela segue). */
async function selectIn<T>(ids: string[], run: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  if (ids.length === 0) return [];
  const results = await Promise.all(chunks(ids).map((part) => run(part)));
  return results.flatMap((r) => (r.error ? [] : ((r.data as T[] | null) ?? [])));
}

export function todayInClinic(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type AuthorizationsBoard = {
  items: BoardItem[];
  /** Nome da terapia pelo código do plano (tabela de preços), quando houver. */
  therapyNames: Record<string, string>;
  insurerLabel: string;
  agentOnline: boolean;
  today: string;
};

export async function loadAuthorizationsBoard(): Promise<AuthorizationsBoard> {
  const db = (await createClient()) as unknown as Db;
  const today = todayInClinic();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);

  const [{ data: insurers }, { data: agents }] = await Promise.all([
    db.from("insurers").select("id, name").eq("active", true),
    db.from("portal_robot_agents").select("last_seen_at").eq("active", true),
  ]);
  const robotInsurers = ((insurers ?? []) as { id: string; name: string }[]).filter((i) => robotPortalForInsurer(i.name));
  const insurerIds = robotInsurers.map((i) => i.id);
  const now = new Date();
  const agentOnline = ((agents ?? []) as { last_seen_at: string | null }[]).some((a) => isAgentOnline(a.last_seen_at, now));
  const insurerLabel = robotInsurers.map((i) => i.name).join(", ") || "IASEP";
  if (insurerIds.length === 0) return { items: [], therapyNames: {}, insurerLabel, agentOnline, today };

  const { data: plans } = await db
    .from("patient_insurance")
    .select("id, patient_id, card_number")
    .in("insurer_id", insurerIds)
    .eq("is_private", false);
  const planRows = (plans ?? []) as { id: string; patient_id: string; card_number: string | null }[];
  const planIds = planRows.map((p) => p.id);
  const patientIds = [...new Set(planRows.map((p) => p.patient_id))];

  type PatientRow = { id: string; full_name: string; status: string };
  type AuthRow = {
    id: string;
    patient_insurance_id: string;
    procedure_code: string;
    status: BoardGuide["status"];
    guide_number: string | null;
    sessions_authorized: number;
    sessions_used: number;
    valid_from: string;
    valid_to: string;
    requested_at: string | null;
    created_at: string;
    previous_authorization_id: string | null;
  };
  type JobRow = {
    id: string;
    patient_id: string | null;
    authorization_id: string | null;
    status: PortalRobotStatus;
    mode: "simular" | "autorizar";
    result: {
      guide_number?: string | null;
      portal_status?: string | null;
      plan_check?: PlanCheck | null;
      auto_registered?: { at: string; entries: { id: string }[]; undone_at?: string } | null;
    } | null;
    requested_at: string;
    finished_at: string | null;
    procedures: { code?: string }[] | null;
  };

  const [patients, auths, jobs, { data: priceRows }] = await Promise.all([
    selectIn<PatientRow>(patientIds, (part) =>
      db.from("patients").select("id, full_name, status").in("id", part).not("status", "in", `(${INACTIVE_PATIENT.join(",")})`),
    ),
    selectIn<AuthRow>(planIds, (part) =>
      db
        .from("authorizations")
        .select(
          "id, patient_insurance_id, procedure_code, status, guide_number, sessions_authorized, sessions_used, valid_from, valid_to, requested_at, created_at, previous_authorization_id",
        )
        .in("patient_insurance_id", part)
        .or(`status.eq.pendente,valid_to.gte.${since}`),
    ),
    // Colunas patient_id/authorization_id vêm da migration 20261111120000; sem ela, sem pedidos (lista vazia).
    selectIn<JobRow>(patientIds, (part) =>
      db
        .from("portal_robot_jobs")
        .select("id, patient_id, authorization_id, status, mode, result, requested_at, finished_at, procedures:payload->procedures")
        .in("patient_id", part)
        .order("requested_at", { ascending: false }),
    ),
    // Tabela de preços só é legível (RLS) por gestor/faturamento; aqui só código e nome, dos convênios
    // que o usuário já enxerga (insurerIds vem dos planos visíveis), pela chave de serviço.
    robotAdmin().from("insurer_price_tables").select("procedure_code, procedure_name").in("insurer_id", insurerIds),
  ]);

  const therapyNames: Record<string, string> = {};
  for (const p of (priceRows ?? []) as { procedure_code: string; procedure_name: string }[]) {
    therapyNames[p.procedure_code] ??= p.procedure_name;
  }

  const patientById = new Map(patients.map((p) => [p.id, p]));
  const planById = new Map(planRows.map((p) => [p.id, p]));
  const guidesByPatient = new Map<string, BoardGuide[]>();
  for (const a of auths) {
    const plan = planById.get(a.patient_insurance_id);
    if (!plan) continue;
    const list = guidesByPatient.get(plan.patient_id) ?? [];
    list.push({
      id: a.id,
      procedureCode: a.procedure_code,
      status: a.status,
      guideNumber: a.guide_number,
      sessionsAuthorized: a.sessions_authorized,
      sessionsUsed: a.sessions_used,
      validFrom: a.valid_from,
      validTo: a.valid_to,
      requestedAt: a.requested_at,
      createdAt: a.created_at,
      previousId: a.previous_authorization_id,
    });
    guidesByPatient.set(plan.patient_id, list);
  }
  const jobsByPatient = new Map<string, BoardRobotJob[]>();
  for (const j of jobs) {
    if (!j.patient_id) continue;
    const list = jobsByPatient.get(j.patient_id) ?? [];
    list.push({
      id: j.id,
      authorizationId: j.authorization_id,
      status: j.status,
      mode: j.mode,
      portalGuideNumber: j.result?.guide_number ?? null,
      portalStatus: j.result?.portal_status ?? null,
      planCheck: j.result?.plan_check ?? null,
      autoRegistered:
        j.result?.auto_registered && !j.result.auto_registered.undone_at
          ? { at: j.result.auto_registered.at, ids: j.result.auto_registered.entries.map((e) => e.id) }
          : null,
      requestedAt: j.requested_at,
      finishedAt: j.finished_at,
      procedureCodes: (Array.isArray(j.procedures) ? j.procedures : []).map((p) => String(p?.code ?? "").replace(/\D/g, "")).filter(Boolean),
    });
    jobsByPatient.set(j.patient_id, list);
  }

  const items: BoardItem[] = [];
  for (const patientId of patientIds) {
    const patient = patientById.get(patientId);
    if (!patient) continue; // inativo (alta, evadido, arquivado) ou fora da clínica
    const guides = guidesByPatient.get(patientId) ?? [];
    // Paciente novo do plano (ainda sem guia) também entra: o primeiro pedido sai daqui pelo robô.
    // A Fila de entrada continua mostrando o mesmo cadastro (documentos e agendamento).
    const isNew = guides.length === 0 && patient.status !== "ativo" && patient.status !== "pausado";
    const card = planRows.find((p) => p.patient_id === patientId && p.card_number)?.card_number ?? null;
    items.push(buildBoardItem({ patientId, name: patient.full_name, cardNumber: card, guides, jobs: jobsByPatient.get(patientId) ?? [], isNew }, today));
  }

  return { items, therapyNames, insurerLabel, agentOnline, today };
}
