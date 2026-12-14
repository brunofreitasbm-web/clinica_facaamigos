"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { robotAdmin } from "@/lib/portal-robot";
import { billingUser, loadTherapist, resolveManualGuides } from "@/lib/portal-billing";
import {
  BILLING_PORTAL,
  billingProfessional,
  manualBillingPayload,
  parseGuideNumbers,
  therapyLabel,
  typedBillingProfessional,
  type BillingProfessional,
  type BillingSigner,
} from "@/lib/portal-billing-pure";

type Fail = { success: false; error: string };

/** Tira da fila um pedido de cobrança que o robô ainda não começou. */
export async function cancelPortalBilling(jobId: string): Promise<{ success: true } | Fail> {
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) return { success: false, error: "Só o faturamento ou o gestor pode mexer na cobrança." };
  const { data, error } = await robotAdmin()
    .from("portal_robot_jobs")
    .update({ status: "cancelado", finished_at: new Date().toISOString(), error: "Cancelado pelo faturamento." })
    .eq("id", jobId)
    .eq("clinic_id", me.clinicId)
    .eq("portal", BILLING_PORTAL)
    .eq("status", "na_fila")
    .select("id");
  if (error) return { success: false, error: "Não foi possível cancelar. Tente de novo." };
  if (!data?.length) return { success: false, error: "O robô já começou esta cobrança." };
  revalidatePath("/faturamento/portal");
  return { success: true };
}

const MAX_MANUAL = 40;

/** Supervisores que assinam, um por terapia: do cadastro do CRM ou digitados. O primeiro problema volta como erro. */
async function resolveSigners(clinicId: string, signers: readonly BillingSigner[]): Promise<{ ok: true; list: BillingProfessional[] } | { ok: false; error: string }> {
  const list: BillingProfessional[] = [];
  for (const s of signers.slice(0, 10)) {
    const therapy = String(s.therapy ?? "").slice(0, 40);
    const label = therapyLabel(therapy);
    if (s.typed) {
      const t = s.typed;
      if (!String(t.name ?? "").trim()) return { ok: false, error: `Digite o nome de quem assina ${label}.` };
      const p = typedBillingProfessional({
        name: String(t.name).slice(0, 120),
        council: String(t.council ?? "").slice(0, 60),
        cpf: String(t.cpf ?? "").slice(0, 20),
        therapy,
      });
      if (!p.ok) return { ok: false, error: `${label}: ${p.error.replace(/: completar o cadastro do profissional$/, "")}` };
      list.push({ ...p.professional, therapy });
    } else if (s.crmId) {
      const row = await loadTherapist(clinicId, String(s.crmId));
      if (!row) return { ok: false, error: `Supervisor de ${label} não encontrado: escolha de novo.` };
      const p = billingProfessional(row, therapy);
      if (!p.ok) return { ok: false, error: p.error };
      list.push({ ...p.professional, therapy });
    }
  }
  if (list.length === 0) return { ok: false, error: "Diga quem assina no portal: escolha o supervisor de pelo menos uma terapia." };
  return { ok: true, list };
}

/**
 * Cobrança pelo número da guia (guias impressas): para cada número, põe na fila do robô, que acha a
 * guia no portal, cobra todas as sessões executadas que ele trouxer e, em cada sessão, coloca como
 * executante o supervisor da terapia dela. Guia que está no CRM fica ligada a ela; a que não está
 * vai só com o número (depois da migration 20261214120000).
 * Devolve os números que não deu para pedir, cada um com o motivo e o que fazer.
 */
export async function requestManualBilling(
  text: string,
  signers: BillingSigner[],
  mode: "simular" | "autorizar",
): Promise<{ success: true; queued: number; problems: { number: string; text: string }[] } | Fail> {
  const numbers = parseGuideNumbers(text);
  if (numbers.length === 0) return { success: false, error: "Digite o número de pelo menos uma guia." };
  if (numbers.length > MAX_MANUAL) return { success: false, error: `Mande no máximo ${MAX_MANUAL} guias por vez.` };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) return { success: false, error: "Só o faturamento ou o gestor pode pedir a cobrança." };

  const [resolved, guides] = await Promise.all([resolveSigners(me.clinicId, signers ?? []), resolveManualGuides(me.clinicId, numbers)]);
  if (!resolved.ok) return { success: false, error: resolved.error };
  const professionals = resolved.list;

  const problems: { number: string; text: string }[] = [];
  const inserts: Record<string, unknown>[] = [];
  for (const g of guides) {
    if (g.openJob) {
      problems.push({ number: g.number, text: "já está na fila do robô" });
      continue;
    }
    const payload = manualBillingPayload({
      typedNumber: g.number,
      authorization: g.authorization,
      providerGuide: g.providerGuide,
      professional: professionals[0],
    });
    payload.professionals = professionals;
    inserts.push({
      clinic_id: me.clinicId,
      authorization_id: g.authorization?.id ?? null,
      patient_id: null,
      portal: BILLING_PORTAL,
      mode,
      payload,
      requested_by: me.userId,
    });
  }

  const admin = robotAdmin();
  const results = await Promise.all(inserts.map((row) => admin.from("portal_robot_jobs").insert(row)));
  let queued = 0;
  results.forEach((r, i) => {
    if (!r.error) queued++;
    else {
      const number = String((inserts[i].payload as { typed_number?: string }).typed_number ?? "");
      const text =
        r.error.code === "23505"
          ? "já está na fila do robô"
          : r.error.code === "23514"
            ? "não está no CRM, e cobrar guia fora do CRM ainda não foi liberado no sistema: registre a guia na ficha do paciente"
            : "não foi possível pôr na fila; tente de novo";
      problems.push({ number, text });
      if (r.error.code !== "23505" && r.error.code !== "23514") console.error("[portal-billing] manual insert", r.error);
    }
  });
  if (queued > 0) revalidatePath("/faturamento/portal");
  return { success: true, queued, problems };
}
