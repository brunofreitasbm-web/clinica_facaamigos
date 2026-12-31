"use server";

import { semesterEnd } from "@/lib/contract-semester-pure";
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
import { AMBIENTE } from "@/lib/nfse/dps";
import { comportamento, ehForma, FORMA_PADRAO } from "@/lib/particular-pagamento-pure";
import { valorNaData } from "@/lib/particular-desconto-pure";
import { creditarFatura, descontoDaFatura } from "@/lib/particular-saldo";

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
  const formaTexto = String(formData.get("paymentMethod") ?? FORMA_PADRAO);
  if (!ehForma(formaTexto)) return { success: false, error: "Escolha a forma de pagamento." };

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
    invoice_day: paymentDay, // a mensalidade automática vence no dia combinado
    payment_method: formaTexto,
    start_date: startDate || undefined,
    // Particular é semestral, qualquer que seja a forma de cobrança.
    ...(planType === "particular" ? { end_date: semesterEnd(startDate || new Date().toISOString().slice(0, 10)) } : {}),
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
    .select("id, patient_id, monthly_fee, payment_day, status, payment_method, sessions_per_month")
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
    .insert({ contract_id: contractId, due_date: dueDate, amount: contract.monthly_fee, status: "pendente", ...(await descontoDaFatura(contractId, dueDate)) })
    .select("id")
    .single();

  if (error || !criada) {
    return { success: false, error: "Não foi possível gerar a fatura." };
  }
  if (contract.sessions_per_month && comportamento(contract.payment_method).creditaAoGerar) {
    await creditarFatura({ contractId, patientId: contract.patient_id, invoiceId: criada.id, sessions: contract.sessions_per_month, validFrom: `${dueDate.slice(0, 7)}-01`, note: "Pacote mensal", userId: staff.userId }).catch(() => undefined);
  }
  // Boleto na hora; se o Asaas não estiver conectado ou falhar, a fatura fica e o botão "Gerar boleto" tenta de novo.
  await emitirBoleto(criada.id);

  revalidatePath(CONTRATOS_PATH);
  return { success: true };
}

/**
 * Confirma o recebimento de uma fatura (cartão da clínica, PIX/dinheiro direto). A data do recebimento decide o
 * desconto de pontualidade; o método vem da forma de pagamento do contrato. Lança o crédito de sessões do pacote.
 */
export async function markInvoicePaid(invoiceId: string, dataRecebimento?: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const data = dataRecebimento || hoje;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(`${data}T00:00:00Z`))) return { success: false, error: "Escolha uma data de recebimento válida." };
  if (data > hoje) return { success: false, error: "A data do recebimento não pode ser no futuro." };

  const { data: invoice } = await admin
    .from("contract_invoices")
    .select("id, status, amount, asaas_payment_id, desconto_pct, desconto_ate, reference_month, contract_id, patient_contracts!inner(clinic_id, patient_id, payment_method, sessions_per_month)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();

  if (!invoice) {
    return { success: false, error: "Fatura não encontrada." };
  }
  if (invoice.status === "pago" || invoice.status === "cancelado") return { success: false, error: "Esta fatura já foi paga ou cancelada." };

  const forma = comportamento(invoice.patient_contracts.payment_method);
  const valor = valorNaData(Number(invoice.amount), invoice.desconto_pct == null ? null : Number(invoice.desconto_pct), invoice.desconto_ate, data);
  const { error } = await admin
    .from("contract_invoices")
    .update({
      status: "pago",
      paid_at: `${data}T12:00:00-03:00`,
      paid_method: forma.metodoBaixa ?? "manual",
      paid_amount: valor,
    })
    .eq("id", invoiceId)
    .in("status", ["pendente", "atrasado"]); // clique duplo ou webhook ao mesmo tempo: só o primeiro grava

  if (error) {
    return { success: false, error: "Não foi possível marcar a fatura como paga." };
  }
  // Pago por fora (dinheiro, PIX direto): o boleto aberto no Asaas não pode ser cobrado de novo.
  await cancelarBoleto(invoice.asaas_payment_id);

  const sessoes = invoice.patient_contracts.sessions_per_month;
  if (sessoes && !forma.creditaAoGerar) {
    try {
      await creditarFatura({
        contractId: invoice.contract_id,
        patientId: invoice.patient_contracts.patient_id,
        invoiceId,
        sessions: sessoes,
        validFrom: invoice.reference_month ?? data.slice(0, 7) + "-01",
        note: "Recebimento confirmado",
        userId: staff.userId,
      });
    } catch {
      return { success: false, error: "O pagamento foi registrado, mas o saldo de sessões não foi atualizado. Avise a gestão." };
    }
  }

  revalidatePath(CONTRATOS_PATH);
  revalidatePath("/supervisao/particulares");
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
    .eq("ambiente", AMBIENTE)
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
