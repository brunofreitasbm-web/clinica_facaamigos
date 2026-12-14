import "server-only";
// Cobrança no portal do plano pelo robô: leitura do banco para a tela do faturamento e para
// montar o pedido. As regras ficam em lib/portal-billing-pure.ts.
//
// A tela é do faturamento/gestor, e o RLS dos pedidos do robô é da recepção: tudo aqui lê
// com a chave de serviço, SEMPRE preso à clínica de quem está logado (conferida antes).
import type { SupabaseClient } from "@supabase/supabase-js";
import { robotAdmin } from "@/lib/portal-robot";
import { isAgentOnline, robotPortalForInsurer } from "@/lib/portal-robot-pure";
import {
  BILLING_PORTAL,
  buildBillingGuides,
  digits,
  monthEndIso,
  type BillingAuthorizationRow,
  type BillingGuide,
  type BillingJobRow,
  type BillingSessionRow,
  type BillingTherapistRow,
} from "@/lib/portal-billing-pure";

/** Sessões realizadas até tantos dias antes do fim do mês ainda entram (guia que atravessa meses). */
const LOOKBACK_DAYS = 120;
const CHUNK = 150;

async function selectIn<T>(ids: readonly string[], run: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const parts: string[][] = [];
  for (let i = 0; i < unique.length; i += CHUNK) parts.push(unique.slice(i, i + CHUNK));
  const results = await Promise.all(parts.map((p) => run(p)));
  return results.flatMap((r) => {
    if (r.error) console.error("[portal-billing]", r.error);
    return r.error ? [] : ((r.data as T[] | null) ?? []);
  });
}

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export type BillingBoard = { month: string; guides: BillingGuide[]; agentOnline: boolean };

export async function loadBillingBoard(clinicId: string, month: string): Promise<BillingBoard> {
  const db = robotAdmin();
  const end = monthEndIso(month);
  const start = new Date(Date.parse(end) - LOOKBACK_DAYS * 86_400_000).toISOString();

  const [{ data: authRows, error: authError }, { data: agents }] = await Promise.all([
    db
      .from("authorizations")
      .select(
        "id, guide_number, authorization_password, procedure_code, status, patient_insurance:patient_insurance!inner(card_number, patient_id, insurers!inner(name, clinic_id), patients!inner(full_name, clinic_id))",
      )
      .in("status", ["ativa", "esgotada", "vencida"])
      .eq("patient_insurance.insurers.clinic_id", clinicId)
      .gte("valid_to", start.slice(0, 10)),
    db.from("portal_robot_agents").select("last_seen_at").eq("clinic_id", clinicId).eq("active", true),
  ]);
  if (authError) console.error("[portal-billing] authorizations", authError);

  type AuthRow = {
    id: string;
    guide_number: string | null;
    authorization_password: string | null;
    procedure_code: string;
    patient_insurance: One<{
      card_number: string | null;
      patient_id: string;
      insurers: One<{ name: string; clinic_id: string }>;
      patients: One<{ full_name: string | null; clinic_id: string }>;
    }>;
  };
  const authorizations: BillingAuthorizationRow[] = [];
  for (const row of (authRows ?? []) as AuthRow[]) {
    const plan = one(row.patient_insurance);
    const insurer = one(plan?.insurers ?? null);
    const patient = one(plan?.patients ?? null);
    if (!plan || !patient || patient.clinic_id !== clinicId || !robotPortalForInsurer(insurer?.name)) continue;
    authorizations.push({
      id: row.id,
      guideNumber: row.guide_number,
      password: row.authorization_password,
      procedureCode: row.procedure_code,
      patientId: plan.patient_id,
      patientName: patient.full_name ?? "Paciente",
      cardNumber: plan.card_number,
    });
  }

  const sessionRows = await selectIn<{ id: string; authorization_id: string; starts_at: string; therapist_id: string; discipline: string | null }>(
    authorizations.map((a) => a.id),
    (part) =>
      db
        .from("appointments")
        .select("id, authorization_id, starts_at, therapist_id, discipline")
        .in("authorization_id", part)
        .eq("status", "realizada")
        .gte("starts_at", start)
        .lt("starts_at", end),
  );
  const sessions: BillingSessionRow[] = sessionRows.map((s) => ({
    appointmentId: s.id,
    authorizationId: s.authorization_id,
    startsAt: s.starts_at,
    therapistId: s.therapist_id,
    discipline: s.discipline,
  }));

  // Só as guias com sessão no período, ou com pedido de cobrança, interessam daqui pra frente.
  const withSessions = [...new Set(sessions.map((s) => s.authorizationId))];
  const [therapistRows, jobRows, robotJobs] = await Promise.all([
    selectIn<{
      id: string;
      full_name: string;
      cpf: string | null;
      council_type: string | null;
      council_number: string | null;
      council_uf: string | null;
      discipline: string | null;
    }>(
      sessions.map((s) => s.therapistId),
      (part) => db.from("profiles").select("id, full_name, cpf, council_type, council_number, council_uf, discipline").in("id", part),
    ),
    selectIn<{
      id: string;
      authorization_id: string;
      status: BillingJobRow["status"];
      mode: BillingJobRow["mode"];
      payload: { sessions?: { appointment_id?: string }[] } | null;
      result: { message?: string | null; billing?: { guide_number?: string | null; portal_id?: string | null } | null } | null;
      requested_at: string;
      finished_at: string | null;
      error: string | null;
    }>(authorizations.map((a) => a.id), (part) =>
      db
        .from("portal_robot_jobs")
        .select("id, authorization_id, status, mode, payload, result, requested_at, finished_at, error")
        .eq("clinic_id", clinicId)
        .eq("portal", BILLING_PORTAL)
        .in("authorization_id", part),
    ),
    // Nº da guia do prestador das guias pedidas pelo robô (é por ele que o portal acha a solicitação).
    selectIn<{ result: { guide_number?: string | null; plan_check?: { operatorGuide?: string | null } | null } | null }>(
      [...new Set(authorizations.filter((a) => withSessions.includes(a.id)).map((a) => a.patientId))],
      (part) =>
        db
          .from("portal_robot_jobs")
          .select("result")
          .eq("clinic_id", clinicId)
          .neq("portal", BILLING_PORTAL)
          .in("patient_id", part)
          .in("status", ["enviado", "verificar"]),
    ),
  ]);

  const therapists: BillingTherapistRow[] = therapistRows.map((t) => ({
    id: t.id,
    name: t.full_name,
    cpf: t.cpf,
    councilType: t.council_type,
    councilNumber: t.council_number,
    councilUf: t.council_uf,
    discipline: t.discipline,
  }));
  const jobs: BillingJobRow[] = jobRows.map((j) => ({
    id: j.id,
    authorizationId: j.authorization_id,
    status: j.status,
    mode: j.mode,
    appointmentIds: (j.payload?.sessions ?? []).map((s) => s.appointment_id ?? "").filter(Boolean),
    requestedAt: j.requested_at,
    finishedAt: j.finished_at,
    error: j.error,
    billingGuideNumber: j.result?.billing?.guide_number ?? null,
    portalId: j.result?.billing?.portal_id ?? null,
    message: j.result?.message ?? null,
  }));
  const providerGuides: Record<string, string> = {};
  for (const j of robotJobs) {
    const operator = digits(j.result?.plan_check?.operatorGuide);
    const provider = digits(j.result?.guide_number);
    if (operator && provider) providerGuides[operator] = provider;
  }

  const now = new Date();
  return {
    month,
    guides: buildBillingGuides({ month, authorizations, sessions, therapists, jobs, providerGuides }),
    agentOnline: ((agents ?? []) as { last_seen_at: string | null }[]).some((a) => isAgentOnline(a.last_seen_at, now)),
  };
}

/** Clínica e papel de quem está logado; a cobrança é do faturamento e do gestor. */
export async function billingUser(supabase: SupabaseClient): Promise<{ userId: string; clinicId: string } | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("clinic_id, role").eq("id", user.id).maybeSingle();
  const p = profile as { clinic_id: string; role: string } | null;
  if (!p || !["gestor", "faturamento"].includes(p.role)) return null;
  return { userId: user.id, clinicId: p.clinic_id };
}
