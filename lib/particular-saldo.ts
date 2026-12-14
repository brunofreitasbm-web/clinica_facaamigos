// Só servidor. Créditos e saldo de sessões do pacote particular.
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { saldo } from "@/lib/particular-saldo-pure";
import { dataDoMes, regraEfetiva } from "@/lib/particular-desconto-pure";

export type SaldoPaciente = { comprado: number; consumido: number; consumidoMesAnterior: number; saldo: number };

/** Lança o crédito da fatura; o índice único por fatura impede crédito duplicado (clique duplo, webhook + manual). */
export async function creditarFatura(args: { contractId: string; patientId: string; invoiceId: string; sessions: number; validFrom: string; note: string; userId?: string }) {
  const { error } = await createAdminClient().from("package_session_credits").insert({
    clinic_id: DEV_CLINIC_ID,
    patient_id: args.patientId,
    contract_id: args.contractId,
    invoice_id: args.invoiceId,
    sessions: args.sessions,
    valid_from: args.validFrom,
    note: args.note,
    created_by: args.userId ?? null,
  });
  if (error && error.code !== "23505") throw new Error(error.message);
}

/**
 * Saldo por paciente: créditos - sessões realizadas (sem avaliação) desde o primeiro crédito.
 * Duas consultas em paralelo; `monthStart` e `prevMonthStart` (AAAA-MM-DD) dão o comparativo do mês anterior.
 */
export async function carregarSaldos(patientIds: string[], monthStart: string, prevMonthStart: string): Promise<Map<string, SaldoPaciente>> {
  const out = new Map<string, SaldoPaciente>();
  if (!patientIds.length) return out;
  const db = createAdminClient();
  const { data: creditos } = await db.from("package_session_credits").select("patient_id, sessions, valid_from").in("patient_id", patientIds);
  const desde = new Map<string, string>();
  const comprado = new Map<string, number>();
  for (const c of creditos ?? []) {
    comprado.set(c.patient_id, (comprado.get(c.patient_id) ?? 0) + c.sessions);
    const atual = desde.get(c.patient_id);
    if (!atual || c.valid_from < atual) desde.set(c.patient_id, c.valid_from);
  }
  const comCredito = [...comprado.keys()];
  if (!comCredito.length) return out;
  const menor = [...desde.values()].sort()[0];
  const { data: sessoes } = await db
    .from("appointments")
    .select("patient_id, starts_at")
    .in("patient_id", comCredito)
    .eq("status", "realizada")
    .eq("is_evaluation", false)
    .gte("starts_at", `${menor}T00:00:00-03:00`);
  const consumido = new Map<string, number>();
  const anterior = new Map<string, number>();
  for (const s of sessoes ?? []) {
    const dia = s.starts_at.slice(0, 10);
    if (dia < (desde.get(s.patient_id) ?? "")) continue;
    consumido.set(s.patient_id, (consumido.get(s.patient_id) ?? 0) + 1);
    if (dia >= prevMonthStart && dia < monthStart) anterior.set(s.patient_id, (anterior.get(s.patient_id) ?? 0) + 1);
  }
  for (const id of comCredito) {
    const c = comprado.get(id)!;
    const u = consumido.get(id) ?? 0;
    out.set(id, { comprado: c, consumido: u, consumidoMesAnterior: anterior.get(id) ?? 0, saldo: saldo(c, u) });
  }
  return out;
}

/** Desconto vigente da mensalidade de um contrato (exceção do contrato ou padrão da clínica) para um vencimento AAAA-MM-DD. */
export async function descontoDaFatura(contractId: string, vencimento: string): Promise<{ desconto_pct: number | null; desconto_ate: string | null }> {
  const db = createAdminClient();
  const [{ data: c }, { data: cfg }] = await Promise.all([
    db.from("patient_contracts").select("desconto_pct, desconto_ate_dia, invoice_day, payment_day").eq("id", contractId).maybeSingle(),
    db.from("particular_billing_config").select("desconto_pct, desconto_ate_dia").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
  ]);
  if (!c) return { desconto_pct: null, desconto_ate: null };
  const regra = regraEfetiva(
    { desconto_pct: c.desconto_pct, desconto_ate_dia: c.desconto_ate_dia },
    { desconto_pct: cfg?.desconto_pct ?? null, desconto_ate_dia: cfg?.desconto_ate_dia ?? null },
    Number(vencimento.slice(8, 10)),
  );
  return regra ? { desconto_pct: regra.pct, desconto_ate: dataDoMes(vencimento, regra.ateDia) } : { desconto_pct: null, desconto_ate: null };
}
