// Só servidor. Transforma uma fatura (contract_invoices) em boleto no Asaas, sem nunca duplicar.
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { asaas, AsaasError, carregarConfig } from "./client";
import { corpoCobranca, escolherPagador, vencimentoValido } from "./pure";
import { diasAntesDoVencimento } from "@/lib/particular-desconto-pure";
import { comportamento } from "@/lib/particular-pagamento-pure";

export type Resultado = { ok: true; jaExistia?: boolean } | { ok: false; erro: string };

const admin = () => createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function emitirBoleto(invoiceId: string): Promise<Resultado> {
  const cfg = await carregarConfig();
  if (!cfg) return { ok: false, erro: "Cobrança não conectada. Abra a aba Cobrança e informe a chave do Asaas." };

  const db = admin();
  const { data: fatura } = await db
    .from("contract_invoices")
    .select("id, due_date, amount, status, description, asaas_payment_id, desconto_pct, desconto_ate, patient_contracts!inner(patient_id, payment_method, patients!inner(id, full_name, cpf, asaas_customer_id))")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!fatura) return { ok: false, erro: "Fatura não encontrada." };
  if (fatura.asaas_payment_id) return { ok: true, jaExistia: true };
  if (fatura.status === "pago" || fatura.status === "cancelado") return { ok: false, erro: "Esta fatura já foi paga ou cancelada." };

  if (!comportamento(fatura.patient_contracts.payment_method).emiteBoletoAsaas) {
    return { ok: false, erro: "Esta mensalidade é paga na clínica. Confirme o recebimento quando o pagamento chegar." };
  }

  const paciente = fatura.patient_contracts.patients;
  try {
    let customer: string | null = paciente.asaas_customer_id;
    if (!customer) {
      const { data: resp } = await db.from("guardians").select("full_name, cpf, email, phone, is_financial").eq("patient_id", paciente.id);
      const pagador = escolherPagador(paciente, resp ?? []);
      if (!pagador) {
        return { ok: false, erro: `Falta o CPF do responsável financeiro de ${paciente.full_name}. Complete o cadastro do paciente.` };
      }
      customer = (
        await asaas.criarCliente(cfg, { name: pagador.nome, cpfCnpj: pagador.cpf, email: pagador.email, mobilePhone: pagador.telefone, externalReference: paciente.id })
      ).id;
      await db.from("patients").update({ asaas_customer_id: customer }).eq("id", paciente.id);
    }

    const vencimento = vencimentoValido(fatura.due_date, todayInTimeZone(CLINIC_TIMEZONE));
    // Vencimento adiado: o desconto vale até a data limite original; só envia se ainda cabe antes do vencimento.
    const desconto =
      fatura.desconto_pct && fatura.desconto_ate && fatura.desconto_ate <= vencimento
        ? { pct: Number(fatura.desconto_pct), diasAntes: diasAntesDoVencimento(fatura.desconto_ate, vencimento) }
        : null;
    const cobranca = await asaas.criarCobranca(
      cfg,
      corpoCobranca({
        customer,
        invoiceId,
        valor: Number(fatura.amount),
        vencimento,
        desconto,
        descricao: fatura.description ?? "Mensalidade — atendimento particular",
        multaPct: cfg.multaPct,
        jurosMesPct: cfg.jurosMesPct,
      }),
    );
    const pix = await asaas.pixQrCode(cfg, cobranca.id).catch(() => null);
    // Só grava se ninguém emitiu antes (botão x cron ao mesmo tempo); quem perde cancela a cobrança extra.
    const { data: gravada } = await db
      .from("contract_invoices")
      .update({
        asaas_payment_id: cobranca.id,
        asaas_status: cobranca.status,
        boleto_url: cobranca.bankSlipUrl ?? null,
        invoice_url: cobranca.invoiceUrl ?? null,
        pix_code: pix?.payload ?? null,
        asaas_error: null,
      })
      .eq("id", invoiceId)
      .is("asaas_payment_id", null)
      .select("id");
    if (!gravada?.length) {
      await asaas.cancelarCobranca(cfg, cobranca.id).catch(() => undefined);
      return { ok: true, jaExistia: true };
    }
    return { ok: true };
  } catch (e) {
    const erro = e instanceof AsaasError ? e.message : "Não foi possível gerar o boleto. Tente de novo.";
    await db.from("contract_invoices").update({ asaas_error: erro }).eq("id", invoiceId);
    return { ok: false, erro };
  }
}

/** Cancela a cobrança no Asaas (fatura paga por fora ou cancelada). Falha silenciosa: o estado local manda. */
export async function cancelarBoleto(asaasPaymentId: string | null): Promise<void> {
  if (!asaasPaymentId) return;
  const cfg = await carregarConfig();
  if (cfg) await asaas.cancelarCobranca(cfg, asaasPaymentId).catch(() => undefined);
}
