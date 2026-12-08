import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { authenticateAgent, DOCUMENTS_BUCKET, type PortalRobotJobRow } from "@/lib/portal-robot";
import { sniffAllowed } from "@/lib/upload-bytes";

export const dynamic = "force-dynamic";

const PDF = new Set(["application/pdf"]);
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Guia TISS autorizada que o agente baixou nos Detalhes do portal. Vira documento
 * "Autorização" do paciente (uma vez por pedido) e o id fica na leitura da resposta
 * (result.plan_check.tissDocumentId), para a recepção abrir ao conferir.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { admin, agent } = auth;

  const jobId = new URL(req.url).searchParams.get("job_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data } = await admin.from("portal_robot_jobs").select("*").eq("id", jobId).eq("clinic_id", agent.clinic_id).maybeSingle();
  const job = data as (PortalRobotJobRow & { patient_id: string | null }) | null;
  if (!job || !job.patient_id) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const result = (job.result ?? {}) as Record<string, unknown> & { plan_check?: Record<string, unknown> | null; guide_number?: string | null };
  if (!result.plan_check) return NextResponse.json({ error: "no_plan_check" }, { status: 409 });
  if (result.plan_check.tissDocumentId) return NextResponse.json({ document_id: result.plan_check.tissDocumentId });

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES || !sniffAllowed(bytes, PDF)) {
    return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  }

  const documentId = randomUUID();
  const guide = String(result.guide_number ?? "").replace(/\D/g, "") || "portal";
  const storagePath = `${job.patient_id}/${documentId}/guia-tiss-${guide}.pdf`;
  const { error: uploadError } = await admin.storage.from(DOCUMENTS_BUCKET).upload(storagePath, bytes, { contentType: "application/pdf", upsert: false });
  if (uploadError) {
    console.error("[portal-robot/plan-check-file] upload", uploadError);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
  const { error: insertError } = await admin.from("documents").insert({
    id: documentId,
    patient_id: job.patient_id,
    category: "autorizacao",
    storage_path: storagePath,
    uploaded_by: job.confirmed_by ?? job.requested_by,
    content_sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  if (insertError) {
    console.error("[portal-robot/plan-check-file] insert", insertError);
    await admin.storage.from(DOCUMENTS_BUCKET).remove([storagePath]);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  await admin
    .from("portal_robot_jobs")
    .update({ result: { ...result, plan_check: { ...result.plan_check, tissDocumentId: documentId } } })
    .eq("id", job.id);
  revalidatePath("/recepcao/autorizacoes");
  revalidatePath(`/recepcao/pacientes/${job.patient_id}`);
  return NextResponse.json({ document_id: documentId });
}
