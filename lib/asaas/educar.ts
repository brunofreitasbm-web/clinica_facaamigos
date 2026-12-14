// Só servidor. Sequência de e-mails que ensina a família a pagar, disparada pelo asaas_tick.
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_ORIGIN, CLINIC_NAME } from "@/lib/clinic-identity";
import { renderBrandEmailHtml, sendEmail } from "@/lib/email";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { emailEducacao, passoDevido } from "./educacao-pure";
import type { AsaasConfig } from "./client";

const admin = () => createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const MAX_POR_RODADA = 10;

/** Envia até 10 e-mails devidos. Registra antes de enviar (idempotente) e desfaz o registro se o envio falhar. */
export async function enviarEducacaoDevida(cfg: Pick<AsaasConfig, "multaPct" | "jurosMesPct">, hoje: string): Promise<number> {
  const db = admin();
  const desde = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const { data: boletos } = await db
    .from("contract_invoices")
    .select("created_at, patient_contracts!inner(patient_id, plan_type, patients!inner(full_name))")
    .not("asaas_payment_id", "is", null)
    .eq("patient_contracts.plan_type", "particular")
    .gte("created_at", desde)
    .order("created_at")
    .limit(100);
  if (!boletos?.length) return 0;

  const primeiro = new Map<string, { data: string; crianca: string }>();
  for (const b of boletos) {
    const c = b.patient_contracts as { patient_id: string; patients: { full_name: string } };
    if (!primeiro.has(c.patient_id)) primeiro.set(c.patient_id, { data: b.created_at.slice(0, 10), crianca: c.patients.full_name });
  }
  const ids = [...primeiro.keys()];

  const [{ data: logs }, { data: responsaveis }] = await Promise.all([
    db.from("family_email_log").select("patient_id, step").in("patient_id", ids),
    db.from("guardians").select("patient_id, full_name, email, is_financial").in("patient_id", ids),
  ]);
  const enviados = new Map<string, string[]>();
  for (const l of logs ?? []) enviados.set(l.patient_id, [...(enviados.get(l.patient_id) ?? []), l.step]);

  let total = 0;
  for (const [patientId, info] of primeiro) {
    if (total >= MAX_POR_RODADA) break;
    const passo = passoDevido(info.data, hoje, enviados.get(patientId) ?? []);
    if (!passo) continue;
    type Resp = { patient_id: string; full_name: string | null; email: string | null; is_financial: boolean | null };
    const resp = pickFinancialOrFirst(((responsaveis ?? []) as Resp[]).filter((g) => g.patient_id === patientId && g.email?.includes("@")));
    if (!resp) continue;

    const { error: conflito } = await db.from("family_email_log").insert({ patient_id: patientId, step: passo });
    if (conflito) continue; // outro processo já registrou este e-mail
    const e = emailEducacao(passo, { responsavel: resp.full_name, crianca: info.crianca, portalUrl: `${APP_ORIGIN}/familia`, multaPct: cfg.multaPct, jurosMesPct: cfg.jurosMesPct });
    const r = await sendEmail({
      to: resp.email!,
      subject: e.subject,
      text: e.text,
      html: renderBrandEmailHtml({ title: e.title, preheader: `${CLINIC_NAME} · pagamento`, contentHtml: e.contentHtml, actionButton: e.botao }),
    });
    if (r.success) total++;
    else await db.from("family_email_log").delete().eq("patient_id", patientId).eq("step", passo);
  }
  return total;
}
