"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ActionResult } from "@/lib/action-result";
import { cancelarBoleto, emitirBoleto } from "@/lib/asaas/cobrar";
import { enviarAviso } from "@/lib/asaas/avisar";
import { pedirAceite } from "@/lib/asaas/recorrente";
import { valorAvulsoValido } from "@/lib/asaas/avulso-pure";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { nextCalendarDay, todayInTimeZone } from "@/lib/timezone";
import { ehForma, formaDisponivel } from "@/lib/particular-pagamento-pure";

/** Dá (ou desfaz) a baixa de uma sessão realizada de paciente particular. */
export async function setSessionSettled(appointmentId: string, settled: boolean): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: appt } = await admin
    .from("appointments")
    .select("id, status, patient_id, starts_at, checkout_at, auto_marked, patients!inner(clinic_id, patient_insurance!inner(is_private))")
    .eq("id", appointmentId)
    .eq("patients.clinic_id", DEV_CLINIC_ID)
    .eq("patients.patient_insurance.is_private", true)
    .maybeSingle();
  if (!appt) return { success: false, error: "Sessão de paciente particular não encontrada. Recarregue a página." };
  // Baixa manual: a supervisão confirma a presença quando o terapeuta não fez o check-out. Sessão futura não conta.
  const confirmaPresenca = settled && ["agendada", "confirmada"].includes(appt.status);
  if (appt.status !== "realizada" && !confirmaPresenca) return { success: false, error: "Só dá para dar baixa em sessão realizada." };
  if (confirmaPresenca && new Date(appt.starts_at) > new Date()) return { success: false, error: "Esta sessão ainda não aconteceu." };

  const { error } = await admin
    .from("appointments")
    .update(
      settled
        ? { private_settled_at: new Date().toISOString(), private_settled_by: staff.userId, ...(confirmaPresenca && { status: "realizada" }) }
        // Desfazer presença confirmada à mão (sem check-out e sem marcação automática) devolve a sessão a "confirmada": o saldo volta.
        : { private_settled_at: null, private_settled_by: null, ...(!appt.checkout_at && !appt.auto_marked && appt.status === "realizada" && { status: "confirmada" }) },
    )
    .eq("id", appointmentId);
  if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };

  await cobrarSessaoAvulsa(appt.id, appt.patient_id, appt.starts_at, settled);

  revalidatePath("/supervisao/particulares");
  revalidatePath("/supervisao/contratos");
  return { success: true };
}

/**
 * Plano avulso (Encontro): cada sessão com baixa vira uma cobrança de vencimento em 3 dias (o cron do Asaas
 * emite o boleto). Desfazer a baixa cancela a cobrança ainda aberta. Pacote mensal não passa por aqui.
 */
async function cobrarSessaoAvulsa(appointmentId: string, patientId: string, startsAt: string, settled: boolean) {
  const db = createAdminClient();
  if (!settled) {
    const { data: aberta } = await db
      .from("contract_invoices")
      .select("id, asaas_payment_id")
      .eq("appointment_id", appointmentId)
      .in("status", ["pendente", "atrasado"])
      .maybeSingle();
    if (!aberta) return;
    await db.from("contract_invoices").update({ status: "cancelado" }).eq("id", aberta.id);
    await cancelarBoleto(aberta.asaas_payment_id);
    return;
  }
  const { data: contrato } = await db
    .from("patient_contracts")
    .select("id, monthly_fee, unit_price")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("patient_id", patientId)
    .eq("plan_type", "particular")
    .eq("billing_mode", "avulsa")
    .eq("status", "ativo")
    .limit(1)
    .maybeSingle();
  if (!contrato) return;
  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const data = new Date(startsAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: CLINIC_TIMEZONE });
  // O índice único por appointment_id garante uma cobrança por sessão: o clique duplo cai em conflito e é ignorado.
  await db.from("contract_invoices").insert({
      contract_id: contrato.id,
      appointment_id: appointmentId,
      due_date: nextCalendarDay(nextCalendarDay(nextCalendarDay(hoje))),
      amount: Number(contrato.unit_price ?? contrato.monthly_fee),
      status: "pendente",
      description: `Sessão avulsa — ${data}`,
  });
}

/** Define como o paciente paga o pacote (vale para as próximas mensalidades). */
export async function definirFormaPagamento(contractId: string, forma: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  if (!ehForma(forma)) return { success: false, error: "Escolha uma forma de pagamento da lista." };

  const admin = createAdminClient();
  if (!formaDisponivel(forma, false)) {
    const { data: cfg } = await (admin as any).from("asaas_config").select("aceite_recorrente_ativo").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!formaDisponivel(forma, !!cfg?.aceite_recorrente_ativo)) {
      return { success: false, error: "O cartão recorrente por link ainda não está liberado: ative em Cobrança (pagamento automático)." };
    }
  }
  const { data: updated, error } = await admin
    .from("patient_contracts")
    .update({ payment_method: forma })
    .eq("id", contractId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .select("id");
  if (error || !updated?.length) return { success: false, error: "Não foi possível salvar. Tente de novo." };

  revalidatePath("/supervisao/particulares");
  return { success: true };
}

export type PedidoAceiteResult = { success: true; link: string; enviadoPara: string | null } | { success: false; error: string };

/** Pede o pagamento automático (cartão ou PIX Automático): gera o link e avisa a família por e-mail, se houver. */
export async function pedirPagamentoAutomatico(contractId: string): Promise<PedidoAceiteResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const r = await pedirAceite(contractId, staff.userId);
  if (!r.ok) return { success: false, error: r.erro };
  revalidatePath("/supervisao/particulares");
  return { success: true, link: r.link, enviadoPara: r.enviadoPara };
}

export type CobrarAvulsoResult = { success: true; link: string | null; avisado: boolean } | { success: false; error: string };

/**
 * "Cobrar" avulso (consulta/avaliação sem pacote): cria a fatura de vencimento hoje+3 no contrato avulso do paciente
 * (cria o contrato avulso se ainda não houver), gera o boleto/PIX e já avisa o responsável por WhatsApp.
 */
export async function cobrarAvulso(patientId: string, valorTexto: string, descricaoTexto: string): Promise<CobrarAvulsoResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const valor = valorAvulsoValido(valorTexto);
  if (!valor.ok) return { success: false, error: valor.erro };

  const db = createAdminClient();
  const { data: paciente } = await db.from("patients").select("id, full_name").eq("id", patientId).eq("clinic_id", DEV_CLINIC_ID).maybeSingle();
  if (!paciente) return { success: false, error: "Paciente não encontrado. Recarregue a página." };

  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const vencimento = nextCalendarDay(nextCalendarDay(nextCalendarDay(hoje)));
  let { data: contrato } = await db
    .from("patient_contracts")
    .select("id")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("patient_id", patientId)
    .eq("plan_type", "particular")
    .eq("billing_mode", "avulsa")
    .eq("status", "ativo")
    .limit(1)
    .maybeSingle();
  if (!contrato) {
    const dia = Math.min(Number(vencimento.slice(8, 10)), 28);
    const { data: criado, error } = await db
      .from("patient_contracts")
      .insert({
        clinic_id: DEV_CLINIC_ID,
        patient_id: patientId,
        plan_type: "particular",
        billing_mode: "avulsa",
        monthly_fee: valor.valor,
        payment_day: dia,
        invoice_day: dia,
        payment_method: "asaas_boleto_pix",
        start_date: hoje,
        notes: "Cobranças avulsas (criado ao cobrar).",
      })
      .select("id")
      .single();
    if (error || !criado) return { success: false, error: "Não foi possível preparar a cobrança. Tente de novo." };
    contrato = criado;
  }

  const descricao = descricaoTexto.trim().slice(0, 120) || "Atendimento particular avulso";
  const { data: fatura, error: erroFatura } = await db
    .from("contract_invoices")
    .insert({ contract_id: contrato.id, due_date: vencimento, amount: valor.valor, status: "pendente", description: descricao })
    .select("id")
    .single();
  if (erroFatura || !fatura) return { success: false, error: "Não foi possível criar a cobrança. Tente de novo." };

  const emitido = await emitirBoleto(fatura.id);
  revalidatePath("/supervisao/particulares");
  revalidatePath("/supervisao/contratos");
  if (!emitido.ok) return { success: false, error: emitido.erro };

  const { data: pronta } = await db.from("contract_invoices").select("invoice_url, boleto_url").eq("id", fatura.id).maybeSingle();
  // Aviso por WhatsApp é um extra: se faltar telefone ou modelo, a cobrança segue valendo e a tela mostra o link para copiar.
  const avisado = (await enviarAviso(fatura.id, "emitida").catch(() => ({ ok: false as const }))).ok;
  return { success: true, link: pronta?.invoice_url ?? pronta?.boleto_url ?? null, avisado };
}
