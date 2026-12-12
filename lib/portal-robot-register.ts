import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { promoteToPatientByAuthorization } from "@/lib/patient-stage";
import { pendingWasSent, planRegistration, type PlanCheck } from "@/lib/portal-robot-pure";

/** Como a guia estava antes do registro automático (para o "Desfazer"). */
export type AutoRegisteredEntry = {
  id: string;
  outcome: "autorizada" | "negada";
  previous: { status: string; guide_number: string | null; sessions_authorized: number; valid_from: string; valid_to: string };
};
export type AutoRegistered = { at: string; entries: AutoRegisteredEntry[]; undone_at?: string };

type JobForRegistration = {
  id: string;
  patient_id: string | null;
  authorization_id: string | null;
  requested_at: string;
  requested_by: string | null;
  confirmed_by: string | null;
  payload: { procedures?: { code?: string }[]; lookup_only?: boolean } | null;
};

/**
 * Registro automático da resposta do plano (pedido da recepção, 12/2026): com a resposta
 * final lida no portal, grava cada guia pendente que foi neste pedido — autorizada com o
 * nº da guia, sessões e validade lidas; negada quando o plano negou ou deu 0 sessões.
 * Guarda como cada guia estava para a recepção poder desfazer. Mesma gravação do
 * "Registrar resposta do plano" (authorization-renewal-actions.ts).
 */
export async function autoRegisterPlanAnswer(admin: SupabaseClient, job: JobForRegistration, check: PlanCheck): Promise<AutoRegistered | null> {
  if (!job.patient_id || job.payload?.lookup_only) return null;

  const { data: plans } = await admin.from("patient_insurance").select("id").eq("patient_id", job.patient_id);
  const planIds = ((plans ?? []) as { id: string }[]).map((p) => p.id);
  if (planIds.length === 0) return null;
  const { data: rows } = await admin
    .from("authorizations")
    .select("id, status, procedure_code, guide_number, sessions_authorized, valid_from, valid_to, created_at, previous_authorization_id")
    .in("patient_insurance_id", planIds)
    .eq("status", "pendente");
  type Row = {
    id: string;
    status: string;
    procedure_code: string;
    guide_number: string | null;
    sessions_authorized: number;
    valid_from: string;
    valid_to: string;
    created_at: string;
    previous_authorization_id: string | null;
  };
  const sent = [
    {
      authorizationId: job.authorization_id,
      requestedAt: job.requested_at,
      procedureCodes: (job.payload?.procedures ?? []).map((p) => String(p?.code ?? "").replace(/\D/g, "")).filter(Boolean),
    },
  ];
  // Só as pendentes que foram neste pedido.
  const mine = ((rows ?? []) as Row[]).filter((r) => pendingWasSent({ id: r.id, code: r.procedure_code, createdAt: r.created_at }, sent));
  const plan = planRegistration(
    mine.map((r) => ({ id: r.id, code: r.procedure_code, validFrom: r.valid_from, validTo: r.valid_to })),
    check,
  );
  if (plan.length === 0) return null;

  const by = job.confirmed_by ?? job.requested_by;
  const now = new Date().toISOString();
  const entries: AutoRegisteredEntry[] = [];
  for (const p of plan) {
    const row = mine.find((r) => r.id === p.id)!;
    const update =
      p.outcome === "negada"
        ? { status: "negada" }
        : { status: "ativa", guide_number: p.guideNumber, sessions_authorized: p.sessions, valid_from: p.validFrom, valid_to: p.validTo, approved_at: now };
    const { error } = await admin.from("authorizations").update(update).eq("id", p.id).eq("status", "pendente");
    if (error) {
      console.error("[portal-robot/auto-register]", p.id, error);
      continue;
    }
    entries.push({
      id: p.id,
      outcome: p.outcome,
      previous: { status: row.status, guide_number: row.guide_number, sessions_authorized: row.sessions_authorized, valid_from: row.valid_from, valid_to: row.valid_to },
    });
    if (p.outcome === "autorizada") {
      await promoteToPatientByAuthorization(admin as never, p.id);
      if (row.previous_authorization_id && by) {
        await admin
          .from("authorization_renewal_requests")
          .update({ status: "recebida", resolved_by: by, resolved_at: now })
          .eq("authorization_id", row.previous_authorization_id)
          .in("status", ["pendente", "solicitada_convenio"]);
      }
    }
  }
  return entries.length > 0 ? { at: now, entries } : null;
}
