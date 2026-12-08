import { NextResponse } from "next/server";
import { authenticateAgent, signedLaudoUrl, type PortalRobotJobRow } from "@/lib/portal-robot";
import { agentLatestVersion } from "@/lib/portal-robot-agent-files";

export const dynamic = "force-dynamic";

/**
 * O agente local (robô do portal do plano) pergunta se há pedido na fila. Serve
 * também de "sinal de vida": a Fila de entrada mostra o robô ligado enquanto
 * o agente chama esta rota. A reserva é atômica (claim_portal_robot_job, skip
 * locked), então dois agentes nunca pegam o mesmo pedido. Ver docs/portal-robot.md.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { admin, agent } = auth;

  const { data, error } = await admin.rpc("claim_portal_robot_job", { p_agent_id: agent.id });
  if (error) {
    console.error("[portal-robot/claim]", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
  const job = (Array.isArray(data) ? data[0] : data) as PortalRobotJobRow | undefined;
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
