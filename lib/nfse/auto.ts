// Só servidor. Emite a NFS-e das faturas particulares pagas, se o gestor ligou o automático. Chamado pelo asaas_tick.
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { emitirNota } from "./emitir";
import { elegivelParaNotaAuto, JANELA_NOTA_AUTO_DIAS } from "./auto-pure";

const MAX_POR_RODADA = 3; // cada nota é uma chamada ao governo: poucas por vez

export async function emitirNotasAutomaticas(): Promise<number> {
  const db = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data: config } = await db.from("nfse_config").select("emitir_automatico").eq("clinic_id", DEV_CLINIC_ID).maybeSingle();
  if (!config?.emitir_automatico) return 0;

  const desde = new Date(Date.now() - JANELA_NOTA_AUTO_DIAS * 86_400_000).toISOString();
  const { data: faturas } = await db
    .from("contract_invoices")
    .select("id, status, paid_at, nfse_auto_tentada_em, patient_contracts!inner(clinic_id, plan_type)")
    .eq("status", "pago")
    .is("nfse_auto_tentada_em", null)
    .gte("paid_at", desde)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .eq("patient_contracts.plan_type", "particular")
    .order("paid_at")
    .limit(MAX_POR_RODADA * 3);

  let emitidas = 0;
  let tentadas = 0;
  for (const f of faturas ?? []) {
    if (tentadas >= MAX_POR_RODADA) break;
    const plan_type = (f.patient_contracts as { plan_type: string }).plan_type;
    if (!elegivelParaNotaAuto({ status: f.status, plan_type, paid_at: f.paid_at, nfse_auto_tentada_em: f.nfse_auto_tentada_em }, Date.now())) continue;

    // Reserva a fatura antes de emitir: dois ticks ao mesmo tempo não repetem a nota.
    const { data: reservada } = await db
      .from("contract_invoices")
      .update({ nfse_auto_tentada_em: new Date().toISOString(), nfse_auto_error: null })
      .eq("id", f.id)
      .is("nfse_auto_tentada_em", null)
      .select("id");
    if (!reservada?.length) continue;

    tentadas++;
    const r = await emitirNota(db, f.id).catch((e: unknown) => ({ success: false as const, error: e instanceof Error ? e.message : "Falha ao emitir a nota." }));
    if (r.success) emitidas++;
    else await db.from("contract_invoices").update({ nfse_auto_error: r.error }).eq("id", f.id);
  }
  return emitidas;
}
