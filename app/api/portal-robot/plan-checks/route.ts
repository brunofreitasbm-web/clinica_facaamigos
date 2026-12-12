import { NextResponse } from "next/server";
import { authenticateAgent, type PortalRobotJobRow } from "@/lib/portal-robot";
import { isFinalSituation, type PlanCheck } from "@/lib/portal-robot-pure";

export const dynamic = "force-dynamic";

/** Guias enviadas há mais que isso saem da conferência (o plano já respondeu por outro caminho). */
const MAX_AGE_DAYS = 60;
/** Sem resposta ainda: consulta de novo depois de tanto tempo. */
const RECHECK_HOURS = 2;
const LIMIT = 10;

/**
 * O agente, parado sem pedido, pergunta quais guias enviadas ao plano (ou a conferir) ele deve
 * conferir no portal (Pesquisar Guias). Só as da clínica dele, com nº da guia do
 * prestador, sem resposta final e não conferidas nas últimas horas; as mais antigas primeiro.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { admin, agent } = auth;

  const since = new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("portal_robot_jobs")
    .select("id, payload, result, requested_at, finished_at")
    .eq("clinic_id", agent.clinic_id)
    // "verificar": o robô clicou em Autorizar mas não leu a resposta — a consulta confirma se a guia existe.
    .in("status", ["enviado", "verificar"])
    .gte("finished_at", since)
    .order("finished_at", { ascending: true })
    .limit(200);
  if (error) {
    console.error("[portal-robot/plan-checks]", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  const recheckBefore = Date.now() - RECHECK_HOURS * 3_600_000;
  type Result = PortalRobotJobRow["result"] & { plan_check?: PlanCheck | null; plan_check_requested_at?: string | null };
  const rows = (data ?? []) as Pick<PortalRobotJobRow, "id" | "payload" | "result" | "requested_at">[];
  const asked = (j: (typeof rows)[number]) => Boolean((j.result as Result | null)?.plan_check_requested_at);
  // "Conferir agora" da recepção vem primeiro e passa por cima do intervalo.
  const checks = [...rows.filter(asked), ...rows.filter((j) => !asked(j))]
    .filter((j) => {
      const result = j.result as Result | null;
      if (!result?.guide_number) return false;
      if (result.plan_check_requested_at) return true;
      const last = result.plan_check;
      return !last || (!isFinalSituation(last.situation) && Date.parse(last.checkedAt) < recheckBefore);
    })
    .slice(0, LIMIT)
    .map((j) => ({
      job_id: j.id,
      guide_number: j.result?.guide_number ?? null,
      card_number: j.payload?.card_number ?? null,
      patient_name: j.payload?.patient_name ?? null,
      requested_at: j.requested_at,
    }));
  return NextResponse.json({ checks });
}
