"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { loadParticularPlanCatalog } from "@/lib/particular-plans";
import { billingModeForPlan } from "@/lib/particular-plans-pure";
import type { ActionResult } from "@/lib/action-result";
import { cancelarBoleto, emitirBoleto } from "@/lib/asaas/cobrar";
import { asaas, AsaasError, carregarConfig } from "@/lib/asaas/client";
import { novaDataValida } from "@/lib/asaas/pure";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";

const PLAN_TYPES = ["particular", "reembolso_assistido", "coparticipacao"] as const;
const CONTRATOS_PATH = "/supervisao/contratos";

/**
 * Cadastro de contrato particular/reembolso/co-participação.
 * Operado por Supervisão (e Gestão).
 */
export async function createContract(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const patientId = String(formData.get("patientId") ?? "").trim();
  const planType = String(formData.get("planType") ?? "");
  let monthlyFee = Number(formData.get("monthlyFee"));
  const packageCode = String(formData.get("packageCode") ?? "").trim();
  const paymentDay = Number(formData.get("paymentDay"));
  const startDate = String(formData.get("startDate") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (!patientId) return { success: false, error: "Selecione um paciente." };
  if (!PLAN_TYPES.includes(planType as (typeof PLAN_TYPES)[number])) {
    return { success: false, error: "Selecione uma modalidade válida." };
  }

  const admin = createAdminClient();

  let packageFields: { billing_mode: "avulsa" | "pacote"; sessions_per_month: number; unit_price: number } | null = null;
  if (planType === "particular") {
    const plan = (await loadParticularPlanCatalog(admin, true)).find((p) => p.code === packageCode);
    if (!plan) return { success: false, error: "Selecione o pacote do contrato." };
    monthlyFee = plan.price;
    packageFields = {
      billing_mode: billingModeForPlan(plan),
      sessions_per_month: plan.sessions,
      unit_price: Math.round((plan.price / plan.sessions) * 100) / 100,
    };
  }

  if (!Number.isFinite(monthlyFee) || monthlyFee <= 0) {
    return { success: false, error: "Informe uma mensalidade válida." };
  }
  if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
    return { success: false, error: "O dia de vencimento precisa ser entre 1 e 31." };
  }

  if (planType === "particular") {
    const { data: plans } = await admin
      .from("patient_insurance")
      .select("id")
      .eq("patient_id", patientId)
      .eq("is_private", false)
      .not("insurer_id", "is", null)
      .limit(1);
    if (plans && plans.length > 0) {
      return {
        success: false,
        error: "Este paciente tem plano de saúde — não é possível criar contrato particular puro. Use reembolso assistido ou co-participação.",
      };
    }
  }

  const { error } = await admin.from("patient_contracts").insert({
    clinic_id: DEV_CLINIC_ID,
    patient_id: patientId,
    plan_type: planType,
    monthly_fee: monthlyFee,
    payment_day: paymentDay,
    start_date: startDate || undefined,
    notes: notes || null,
    ...(packageFields ?? {}),
  });

  if (error) {
    return { success: false, error: "Não foi possível criar o contrato — verifique suas permissões." };
  }

  revalidatePath(CONTRATOS_PATH);
  revalidatePath("/supervisao/particulares");
  return { success: true };
}

export async function generateMonthlyInvoice(contractId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();

  const { data: contract, error: contractError } = await admin
    .from("patient_contracts")
    .select("id, monthly_fee, payment_day, status")
    .eq("id", contractId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .single();

  if (contractError || !contract) {
    return { success: false, error: "Contrato não encontrado." };
  }
  if (contract.status !== "ativo") {
    return { success: false, error: "Só é possível gerar fatura para contratos ativos." };
  }

  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10);

  const { data: existing } = await admin
    .from("contract_invoices")
    .select("id")
    .eq("contract_id", contractId)
    .gte("due_date", monthStart)
    .lt("due_date", nextMonthStart)
    .maybeSingle();

  if (existing) {
    return { success: false, error: "A fatura deste mês já foi gerada para este contrato." };
  }

  const paymentDay = Math.min(contract.payment_day, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate());
  const dueDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(paymentDay).padStart(2, "0")}`;

  const { data: criada, error } = await admin
    .from("contract_invoices")
    .insert({ contract_id: contractId, due_date: dueDate, amount: contract.monthly_fee, status: "pendente" })
    .select("id")
    .single();

  if (error || !criada) {
    return { success: false, error: "Não foi possível gerar a fatura." };
  }
  // Boleto na hora; se o Asaas não estiver conectado ou falhar, a fatura fica e o botão "Gerar boleto" tenta de novo.
  await emitirBoleto(criada.id);

  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}

export async function markInvoicePaid(invoiceId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();

  const { data: invoice } = await admin
    .from("contract_invoices")
    .select("id, asaas_payment_id, patient_contracts!inner(clinic_id)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();

  if (!invoice) {
    return { success: false, error: "Fatura não encontrada." };
  }

  const { error } = await admin
    .from("contract_invoices")
    .update({ status: "pago", paid_at: new Date().toISOString(), paid_method: "manual" })
    .eq("id", invoiceId);

  if (error) {
    return { success: false, error: "Não foi possível marcar a fatura como paga." };
  }
  // Pago por fora (dinheiro, PIX direto): o boleto aberto no Asaas não pode ser cobrado de novo.
  await cancelarBoleto(invoice.asaas_payment_id);

  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}

/** Gera (ou gera de novo, após erro) o boleto de uma fatura aberta. */
export async function gerarBoleto(invoiceId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: invoice } = await admin
    .from("contract_invoices")
    .select("id, patient_contracts!inner(clinic_id)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!invoice) return { success: false, error: "Fatura não encontrada." };

  const r = await emitirBoleto(invoiceId);
  if (!r.ok) return { success: false, error: r.erro };
  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}

/** Muda o vencimento do boleto aberto (Asaas e fatura) e reinicia a régua de avisos. */
export async function novaDataFatura(invoiceId: string, novaData: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const valida = novaDataValida(novaData, todayInTimeZone(CLINIC_TIMEZONE));
  if (!valida.ok) return { success: false, error: valida.erro };

  const admin = createAdminClient();
  const { data: fatura } = await admin
    .from("contract_invoices")
    .select("id, status, asaas_payment_id, patient_contracts!inner(clinic_id)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!fatura) return { success: false, error: "Fatura não encontrada." };
  if (fatura.status === "pago" || fatura.status === "cancelado") return { success: false, error: "Esta fatura já foi paga ou cancelada." };
  if (!fatura.asaas_payment_id) return { success: false, error: "Gere o boleto antes de mudar a data." };

  const cfg = await carregarConfig();
  if (!cfg) return { success: false, error: "Cobrança não conectada. Abra a aba Cobrança e informe a chave do Asaas." };
  try {
    await asaas.atualizarCobranca(cfg, fatura.asaas_payment_id, { dueDate: novaData });
  } catch (e) {
    return { success: false, error: e instanceof AsaasError ? e.message : "Não foi possível mudar a data. Tente de novo." };
  }

  const { error } = await admin.from("contract_invoices").update({ due_date: novaData, status: "pendente" }).eq("id", invoiceId);
  if (error) return { success: false, error: "A data mudou no Asaas, mas não foi salva aqui. Tente de novo." };
  // Data nova = régua nova: os lembretes e o aviso de atraso voltam a valer (o "emitida" já foi dado).
  await (admin as any).from("invoice_reminders").delete().eq("invoice_id", invoiceId).neq("kind", "emitida"); // eslint-disable-line @typescript-eslint/no-explicit-any
  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}

/** Devolve ao pagador um pagamento recebido pelo Asaas (PIX ou cartão). Boleto e baixa manual não estornam por aqui. */
export async function estornarFatura(invoiceId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: fatura } = await admin
    .from("contract_invoices")
    .select("id, status, paid_method, asaas_payment_id, patient_contracts!inner(clinic_id)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!fatura) return { success: false, error: "Fatura não encontrada." };
  if (fatura.status !== "pago") return { success: false, error: "Só uma fatura paga pode ser estornada." };
  if (!fatura.asaas_payment_id || !["pix", "cartao"].includes(fatura.paid_method ?? "")) {
    return { success: false, error: "Só pagamentos por PIX ou cartão feitos pelo Asaas podem ser estornados aqui." };
  }

  const { data: nota } = await (admin as any) // eslint-disable-line @typescript-eslint/no-explicit-any
    .from("nfse_docs")
    .select("id")
    .eq("invoice_id", invoiceId)
    .eq("status", "autorizada")
    .maybeSingle();
  if (nota) return { success: false, error: "Esta fatura tem nota fiscal emitida. Cancele a nota antes de estornar." };

  const cfg = await carregarConfig();
  if (!cfg) return { success: false, error: "Cobrança não conectada. Abra a aba Cobrança e informe a chave do Asaas." };
  try {
    await asaas.estornar(cfg, fatura.asaas_payment_id);
  } catch (e) {
    return { success: false, error: e instanceof AsaasError ? e.message : "Não foi possível estornar. Tente de novo." };
  }

  const { error } = await admin.from("contract_invoices").update({ status: "cancelado", asaas_status: "REFUNDED" }).eq("id", invoiceId);
  if (error) return { success: false, error: "O Asaas estornou, mas a fatura não foi atualizada aqui. Atualize a página e avise a gestão." };
  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}
