import { NextResponse } from "next/server";
import { cronRoute } from "@/lib/cron-route";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { nextCalendarDay, todayInTimeZone } from "@/lib/timezone";
import { asaas, carregarConfig } from "@/lib/asaas/client";
import { emitirBoleto } from "@/lib/asaas/cobrar";
import { statusDaCobranca } from "@/lib/asaas/pure";
import { aplicarStatus } from "@/lib/asaas/sync";
import { avisoDevido } from "@/lib/asaas/regua-pure";
import { enviarAviso } from "@/lib/asaas/avisar";
import { enviarEducacaoDevida } from "@/lib/asaas/educar";
import { emitirNotasAutomaticas } from "@/lib/nfse/auto";

export const maxDuration = 60;

const MAX_AVISOS_POR_RODADA = 15;

async function enviarAvisosDevidos(hoje: string): Promise<number> {
  const db = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data: abertas } = await db
    .from("contract_invoices")
    .select("id, due_date, status")
    .not("asaas_payment_id", "is", null)
    .in("status", ["pendente", "atrasado"])
    .order("due_date")
    .limit(60);
  if (!abertas?.length) return 0;

  const { data: previos } = await db
    .from("invoice_reminders")
    .select("invoice_id, kind")
    .eq("status", "enviado")
    .in("invoice_id", abertas.map((f: { id: string }) => f.id));
  const porFatura = new Map<string, string[]>();
  for (const p of previos ?? []) porFatura.set(p.invoice_id, [...(porFatura.get(p.invoice_id) ?? []), p.kind]);

  let enviados = 0;
  for (const f of abertas) {
    if (enviados >= MAX_AVISOS_POR_RODADA) break;
    const tipo = avisoDevido(f, hoje, porFatura.get(f.id) ?? []);
    if (tipo && (await enviarAviso(f.id, tipo)).ok) enviados++;
  }
  return enviados;
}

/**
 * Chamado de 15 em 15 min pelo pg_cron (migration 20261214160000_asaas_cobranca.sql):
 * 1) emite o boleto das faturas particulares que vencem em até 10 dias e ainda não têm;
 * 2) concilia faturas abertas com o Asaas (rede de segurança se um webhook se perder).
 */
export const POST = cronRoute(async () => {
  try {
    const cfg = await carregarConfig();
    if (!cfg) return NextResponse.json({ skipped: "asaas_nao_conectado" });

    const db = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const hoje = todayInTimeZone(CLINIC_TIMEZONE);
    let limite = hoje;
    for (let i = 0; i < 10; i++) limite = nextCalendarDay(limite);

    const [{ data: novas }, { data: abertas }] = await Promise.all([
      db
        .from("contract_invoices")
        .select("id, patient_contracts!inner(clinic_id, plan_type)")
        .is("asaas_payment_id", null)
        .is("asaas_error", null) // fatura com erro só tenta de novo pelo botão (evita martelar o Asaas)
        .in("status", ["pendente", "atrasado"])
        .lte("due_date", limite)
        .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
        .eq("patient_contracts.plan_type", "particular")
        .in("patient_contracts.payment_method", ["asaas_boleto_pix", "link_recorrente"]) // cartão da clínica e pagamento direto não geram boleto
        .order("due_date")
        .limit(20),
      db
        .from("contract_invoices")
        .select("id, asaas_payment_id")
        .not("asaas_payment_id", "is", null)
        .in("status", ["pendente", "atrasado"])
        .order("due_date")
        .limit(30),
    ]);

    let emitidas = 0;
    for (const f of novas ?? []) if ((await emitirBoleto(f.id)).ok) emitidas++;

    let conciliadas = 0;
    for (const f of abertas ?? []) {
      const c = await asaas.consultarCobranca(cfg, f.asaas_payment_id).catch(() => null);
      const novo = c && statusDaCobranca(c.status);
      if (c && novo && (await aplicarStatus(f.asaas_payment_id, novo, { billingType: c.billingType, asaasStatus: c.status })) === "mudou") conciliadas++;
    }
    // Régua de avisos: faturas abertas com boleto emitido (a conciliação acima já atualizou os status).
    const avisados = await enviarAvisosDevidos(hoje);
    const educados = await enviarEducacaoDevida(cfg, hoje).catch((e) => {
      console.error("[Asaas Educação Error]:", e);
      return 0;
    });
    const notas = await emitirNotasAutomaticas().catch((e) => {
      console.error("[Asaas NFS-e Auto Error]:", e);
      return 0;
    });
    return NextResponse.json({ emitidas, conciliadas, avisados, educados, notas });
  } catch (error) {
    console.error("[Asaas Tick Error]:", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
});
