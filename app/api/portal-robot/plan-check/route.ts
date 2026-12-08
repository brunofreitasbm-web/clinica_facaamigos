import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { authenticateAgent } from "@/lib/portal-robot";
import { normalizePlanCheck } from "@/lib/portal-robot-pure";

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
    .select("id, status, result")
    .eq("id", jobId)
    .eq("clinic_id", agent.clinic_id)
    .maybeSingle();
  if (!job || job.status !== "enviado") return NextResponse.json({ error: "not_found" }, { status: 404 });

  const planCheck = normalizePlanCheck(body, new Date());
  const { error } = await admin
    .from("portal_robot_jobs")
    .update({ result: { ...((job.result as Record<string, unknown> | null) ?? {}), plan_check: planCheck } })
    .eq("id", job.id);
  if (error) {
    console.error("[portal-robot/plan-check]", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  revalidatePath("/recepcao/autorizacoes");
  return NextResponse.json({ situation: planCheck.situation });
}
