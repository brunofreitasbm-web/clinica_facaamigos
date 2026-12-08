import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { authenticateAgent, markDraftGuideSentByRobot, type PortalRobotJobRow } from "@/lib/portal-robot";
import { isFinalSituation, normalizePlanCheck } from "@/lib/portal-robot-pure";
import { autoRegisterPlanAnswer } from "@/lib/portal-robot-register";

export const dynamic = "force-dynamic";

/**
 * O agente devolve o que leu no portal sobre uma guia enviada: situação, senha,
 * validade e a quantidade autorizada de cada terapia. Fica guardado no pedido
 * (result.plan_check); as guias do CRM só mudam quando a recepção confirma.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { admin, agent } = auth;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const jobId = body.job_id;
  if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data: job } = await admin
    .from("portal_robot_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("clinic_id", agent.clinic_id)
    .maybeSingle();
  if (!job || (job.status !== "enviado" && job.status !== "verificar")) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const previous = (job.result as Record<string, unknown> | null) ?? {};
  // O pedido de "Conferir agora" foi atendido (com leitura ou não).
  const { plan_check_requested_at: _asked, ...kept } = previous;
  void _asked;
  if (body.skipped === true) {
    await admin.from("portal_robot_jobs").update({ result: kept }).eq("id", job.id);
    revalidatePath("/recepcao/autorizacoes");
    return NextResponse.json({ skipped: true });
  }

  const planCheck = normalizePlanCheck(body, new Date());
  // "verificar" e a guia apareceu na pesquisa do portal: foi enviada de fato.
  const confirmed = job.status === "verificar" && planCheck.situation !== "nao_encontrada";
  const { error } = await admin
    .from("portal_robot_jobs")
    .update({
      result: { ...kept, plan_check: planCheck },
      ...(confirmed ? { status: "enviado", error: null } : {}),
    })
    .eq("id", job.id);
  if (error) {
    console.error("[portal-robot/plan-check]", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
  // Contato novo (Fila de entrada): a guia confirmada no portal marca a etapa 2, como no envio normal.
  if (confirmed) await markDraftGuideSentByRobot(admin, job as PortalRobotJobRow);

  // Resposta final: o robô registra sozinho (uma vez por pedido; "Desfazer" na tela volta atrás).
  if (isFinalSituation(planCheck.situation) && !kept.auto_registered) {
    const registered = await autoRegisterPlanAnswer(admin, job, planCheck);
    if (registered) {
      await admin
        .from("portal_robot_jobs")
        .update({ result: { ...kept, plan_check: planCheck, auto_registered: registered } })
        .eq("id", job.id);
      revalidatePath("/recepcao");
    }
  }

  revalidatePath("/recepcao/autorizacoes");
  return NextResponse.json({ situation: planCheck.situation });
}
