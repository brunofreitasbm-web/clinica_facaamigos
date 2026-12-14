import { NextResponse } from "next/server";
import { authenticateAgent, signedLaudoUrl, type PortalRobotJobRow } from "@/lib/portal-robot";
import { agentLatestVersion } from "@/lib/portal-robot-agent-files";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BILLING_MIN_AGENT_VERSION, BILLING_PORTAL, isBillingAgentVersion, versionAtLeast } from "@/lib/portal-billing-pure";

export const dynamic = "force-dynamic";

/**
 * O agente local (robô do portal do plano) pergunta se há pedido na fila. Serve
 * também de "sinal de vida": a Fila de entrada mostra o robô ligado enquanto
 * o agente chama esta rota. A reserva é atômica (update condicional em claimNext),
 * então dois agentes nunca pegam o mesmo pedido; cobrança só vai para o robô marcado
 * para a cobrança (FAZ_COBRANCA=1 no .env dele). Ver docs/portal-robot.md.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { admin, agent } = auth;

  const version = req.headers.get("x-agent-version");
  const billingAgent = isBillingAgentVersion(version);
  let job: PortalRobotJobRow | null;
  try {
    job = await claimNext(admin, agent.clinic_id, agent.id, billingAgent);
  } catch (error) {
    console.error("[portal-robot/claim]", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
  if (!job) {
    // Sem pedido: a recepção pediu "Conferir agora"? O agente (1.4.0+) confere em seguida.
    const { data: asked } = await admin
      .from("portal_robot_jobs")
      .select("id")
      .eq("clinic_id", agent.clinic_id)
      .in("status", ["enviado", "verificar"])
      .not("result->>plan_check_requested_at", "is", null)
      .limit(1);
    // Versão publicada do agente: o 1.5.0+ se atualiza sozinho quando está parado.
    return NextResponse.json({ job: null, check_now: (asked ?? []).length > 0, latest_version: await agentLatestVersion() });
  }

  // Cobrança exige o agente novo: o mais antigo devolve o pedido à fila e, parado, se atualiza.
  if (job.portal === BILLING_PORTAL && !versionAtLeast(version, BILLING_MIN_AGENT_VERSION)) {
    await admin
      .from("portal_robot_jobs")
      .update({ status: "na_fila", agent_id: null, claimed_at: null, step: 0, step_label: null })
      .eq("id", job.id)
      .eq("status", "em_andamento");
    return NextResponse.json({ job: null, check_now: false, latest_version: await agentLatestVersion() });
  }

  const laudoUrl = job.payload?.laudo?.storage_path ? await signedLaudoUrl(admin, job.payload.laudo.storage_path) : null;
  // Outros anexos do mesmo pedido (agente 1.2.0+ anexa todos; os antigos só o laudo).
  const extraUrls = await Promise.all(
    (job.payload?.extra_attachments ?? []).map(async (a) => ({ name: a.name, url: await signedLaudoUrl(admin, a.storage_path) })),
  );
  return NextResponse.json({
    job: {
      id: job.id,
      portal: job.portal,
      mode: job.mode,
      payload: job.payload,
      laudo_url: laudoUrl,
      extra_urls: extraUrls.filter((a) => a.url),
    },
  });
}

/**
 * Reserva o próximo pedido da fila para este agente. Faz o mesmo que claim_portal_robot_job (volta
 * à realidade os pedidos de agentes que pararam no meio e pega o mais antigo), mas pedido de
 * cobrança só vai para o robô marcado para a cobrança. A reserva é um update condicional
 * (status ainda "na_fila"): dois agentes nunca pegam o mesmo pedido.
 */
async function claimNext(admin: SupabaseClient, clinicId: string, agentId: string, billingAgent: boolean): Promise<PortalRobotJobRow | null> {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const finishedAt = new Date(now).toISOString();
  await Promise.all([
    admin
      .from("portal_robot_jobs")
      .update({ status: "verificar", error: "O robô parou depois da confirmação: confira no portal se a guia foi enviada.", finished_at: finishedAt })
      .eq("clinic_id", clinicId)
      .eq("status", "confirmado")
      .lt("updated_at", ago(15)),
    admin
      .from("portal_robot_jobs")
      .update({ status: "erro", error: "O robô parou no meio do preenchimento. Nada foi enviado ao plano.", finished_at: finishedAt })
      .eq("clinic_id", clinicId)
      .eq("status", "em_andamento")
      .lt("updated_at", ago(15)),
    admin
      .from("portal_robot_jobs")
      .update({ status: "erro", error: "O robô parou no meio do preenchimento. Nada foi enviado ao plano.", finished_at: finishedAt })
      .eq("clinic_id", clinicId)
      .eq("status", "aguardando_confirmacao")
      .lt("updated_at", ago(60)),
  ]);

  for (let attempt = 0; attempt < 3; attempt++) {
    let next = admin.from("portal_robot_jobs").select("id").eq("clinic_id", clinicId).eq("status", "na_fila").order("requested_at").limit(1);
    if (!billingAgent) next = next.neq("portal", BILLING_PORTAL);
    const { data: candidates, error } = await next;
    if (error) throw error;
    const id = (candidates as { id: string }[] | null)?.[0]?.id;
    if (!id) return null;
    const { data: claimed, error: claimError } = await admin
      .from("portal_robot_jobs")
      .update({ status: "em_andamento", agent_id: agentId, claimed_at: new Date().toISOString(), step: 0, step_label: "Abrindo o portal" })
      .eq("id", id)
      .eq("status", "na_fila")
      .select("*")
      .maybeSingle();
    if (claimError) throw claimError;
    if (claimed) return claimed as PortalRobotJobRow;
    // Outro agente pegou este no mesmo instante: tenta o próximo.
  }
  return null;
}
