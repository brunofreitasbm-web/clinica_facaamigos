// Só servidor. Pagamento recorrente por link: gera o pedido, a família aceita sem login e o Asaas cria a assinatura.
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { APP_ORIGIN } from "@/lib/clinic-identity";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { sendEmail, renderBrandEmailHtml } from "@/lib/email";
import { asaas, AsaasError, carregarConfig } from "./client";
import { garantirCliente, emitirBoleto } from "./cobrar";
import { hashToken, novoToken, resumoDoAceite, situacaoDoLink, venceEm, type SituacaoLink } from "./aceite-pure";
import { corpoAssinatura, pagamentoDoMes, primeiroVencimento } from "./recorrente-pure";

const admin = () => createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const METODO = "assinatura";

export type PedidoResultado = { ok: true; link: string; enviadoPara: string | null } | { ok: false; erro: string };

/** Supervisão pede o pagamento automático: gera o link (válido 7 dias), cancela o anterior e avisa por e-mail se houver. */
export async function pedirAceite(contractId: string, userId: string): Promise<PedidoResultado> {
  const db = admin();
  const { data: cfg } = await db.from("asaas_config").select("aceite_recorrente_ativo").eq("clinic_id", DEV_CLINIC_ID).maybeSingle();
  if (!cfg?.aceite_recorrente_ativo) return { ok: false, erro: "O pagamento automático ainda não foi ligado. Ative em Cobrança." };

  const { data: contrato } = await db
    .from("patient_contracts")
    .select("id, status, monthly_fee, payment_method, asaas_subscription_id, patients!inner(id, full_name)")
    .eq("id", contractId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!contrato || contrato.status !== "ativo") return { ok: false, erro: "Contrato não encontrado ou inativo." };
  if (contrato.payment_method !== "link_recorrente") return { ok: false, erro: "Escolha antes a forma “Cartão recorrente por link” para este paciente." };
  if (contrato.asaas_subscription_id) return { ok: false, erro: "A família já aceitou o pagamento automático." };

  const { data: resp } = await db.from("guardians").select("id, full_name, email, phone, is_financial").eq("patient_id", contrato.patients.id);
  type Resp = { id: string; full_name: string | null; email: string | null; phone: string | null; is_financial: boolean | null };
  const responsavel = pickFinancialOrFirst((resp ?? []) as Resp[]);

  // Reenviar cancela o link anterior: nunca ficam dois links válidos.
  await db.from("payment_consents").update({ status: "cancelado" }).eq("contract_id", contractId).eq("method", METODO).eq("status", "enviado");
  const { token, hash } = novoToken();
  const email = (responsavel?.email ?? "").trim();
  const { error } = await db.from("payment_consents").insert({
    contract_id: contractId,
    guardian_id: responsavel?.id ?? null,
    method: METODO,
    token_hash: hash,
    channel: email ? "email" : "link",
    expires_at: venceEm(new Date()).toISOString(),
  });
  if (error) return { ok: false, erro: "Não foi possível gerar o link. Tente de novo." };

  const link = `${APP_ORIGIN}/pagamento/${token}`;
  let enviadoPara: string | null = null;
  if (email) {
    const nome = (responsavel?.full_name ?? "").split(/\s+/)[0] || "tudo bem";
    const r = await sendEmail({
      to: email,
      subject: `Pagamento automático das sessões de ${contrato.patients.full_name.split(/\s+/)[0]}`,
      html: renderBrandEmailHtml({
        title: "Pagamento automático",
        preheader: "Confirme em um toque.",
        contentHtml: `<p>Olá, ${nome}!</p><p>Para facilitar, você pode deixar o pagamento mensal das sessões no automático. Confira o valor e confirme pelo botão abaixo. O link vale por 7 dias.</p>`,
        actionButton: { text: "Ver e confirmar", url: link },
      }),
    });
    if (r.success) enviadoPara = email;
  }
  void userId;
  return { ok: true, link, enviadoPara };
}

export type PedidoPublico =
  | { situacao: Exclude<SituacaoLink, "aberto" | "ja_aceito"> | "inexistente" }
  | { situacao: "aberto"; resumo: string; crianca: string }
  | { situacao: "ja_aceito"; resumo: string; crianca: string };

async function carregarPedido(token: string) {
  const db = admin();
  const { data } = await db
    .from("payment_consents")
    .select("id, status, expires_at, contract_id, guardian_id, patient_contracts!inner(id, monthly_fee, invoice_day, asaas_subscription_id, patients!inner(id, full_name, cpf, asaas_customer_id))")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  return data ?? null;
}

/** O que a página pública mostra. Não devolve nada além do resumo: token errado vira "inexistente". */
export async function lerPedido(token: string): Promise<PedidoPublico> {
  const p = await carregarPedido(token);
  const situacao = situacaoDoLink(p, new Date());
  if (!p || situacao === "inexistente") return { situacao: "inexistente" };
  if (situacao !== "aberto" && situacao !== "ja_aceito") return { situacao };
  const c = p.patient_contracts;
  const crianca = c.patients.full_name.split(/\s+/)[0];
  const resumo = resumoDoAceite({ responsavel: "", crianca, forma: METODO, valor: Number(c.monthly_fee), diaDoMes: c.invoice_day });
  return { situacao, resumo, crianca };
}

export type AceiteResultado = { ok: true; url: string } | { ok: false; erro: string };

/** A família toca em Aceitar: cria a assinatura no Asaas e devolve o link seguro onde escolhe cartão ou PIX Automático. */
export async function aceitarPedido(token: string, ip: string | null, userAgent: string | null): Promise<AceiteResultado> {
  const p = await carregarPedido(token);
  if (!p || situacaoDoLink(p, new Date()) !== "aberto") return { ok: false, erro: "Este link não vale mais. Peça um novo à clínica." };
  const cfg = await carregarConfig();
  if (!cfg) return { ok: false, erro: "A clínica ainda não conectou a cobrança. Fale com a clínica." };

  const db = admin();
  // Reserva o aceite antes de falar com o Asaas: dois toques seguidos não criam duas assinaturas.
  const { data: reservado } = await db
    .from("payment_consents")
    .update({ status: "aceito", accepted_at: new Date().toISOString(), accepted_ip: ip, accepted_user_agent: userAgent })
    .eq("id", p.id)
    .eq("status", "enviado")
    .select("id");
  if (!reservado?.length) return { ok: false, erro: "Este pedido já foi respondido." };

  const desfazer = () => db.from("payment_consents").update({ status: "enviado", accepted_at: null, accepted_ip: null, accepted_user_agent: null }).eq("id", p.id);
  try {
    const c = p.patient_contracts;
    const cliente = await garantirCliente(cfg, c.patients);
    if (!cliente.ok) {
      await desfazer();
      return { ok: false, erro: "Faltam dados do responsável na clínica. Fale com a clínica para completar o cadastro." };
    }
    const { data: faturas } = await db.from("contract_invoices").select("id, due_date, asaas_payment_id").eq("contract_id", c.id).in("status", ["pendente", "atrasado"]);
    const vencimento = primeiroVencimento(
      (faturas ?? []).map((f: { due_date: string; asaas_payment_id: string | null }) => ({ due_date: f.due_date, temCobranca: !!f.asaas_payment_id })),
      todayInTimeZone(CLINIC_TIMEZONE),
      c.invoice_day,
    );
    const assinatura = await asaas.criarAssinatura(
      cfg,
      corpoAssinatura({ customer: cliente.id, contractId: c.id, valor: Number(c.monthly_fee), proximoVencimento: vencimento, descricao: "Mensalidade — atendimento particular" }),
    );
    await db.from("patient_contracts").update({ asaas_subscription_id: assinatura.id }).eq("id", c.id);
    await db.from("payment_consents").update({ asaas_ref: assinatura.id }).eq("id", p.id);

    const { data: lista } = await asaas.pagamentosDaAssinatura(cfg, assinatura.id);
    const primeira = pagamentoDoMes(lista ?? [], vencimento) ?? lista?.[0];
    // Vincula a primeira cobrança à fatura aberta (se houver) para a baixa automática funcionar já no primeiro pagamento.
    const aberta = (faturas ?? []).find((f: { asaas_payment_id: string | null }) => !f.asaas_payment_id);
    if (aberta) await emitirBoleto(aberta.id).catch(() => undefined);
    const url = primeira?.invoiceUrl;
    if (!url) return { ok: false, erro: "Pedido aceito, mas o link de pagamento ainda não ficou pronto. A clínica entra em contato." };
    return { ok: true, url };
  } catch (e) {
    await desfazer();
    return { ok: false, erro: e instanceof AsaasError ? "Não foi possível confirmar agora. Tente de novo em instantes." : "Algo deu errado. Tente de novo." };
  }
}

/** A família cancela pelo mesmo link: cancela a assinatura no Asaas e libera o contrato para outra forma. */
export async function cancelarAceite(token: string): Promise<{ ok: boolean; erro?: string }> {
  const p = await carregarPedido(token);
  const subId = p?.patient_contracts.asaas_subscription_id;
  if (!p || p.status !== "aceito" || !subId) return { ok: false, erro: "Não há pagamento automático ativo neste link." };
  const cfg = await carregarConfig();
  if (!cfg) return { ok: false, erro: "Fale com a clínica para cancelar." };
  try {
    await asaas.cancelarAssinatura(cfg, subId);
  } catch {
    return { ok: false, erro: "Não foi possível cancelar agora. Tente de novo ou fale com a clínica." };
  }
  const db = admin();
  await db.from("patient_contracts").update({ asaas_subscription_id: null }).eq("id", p.contract_id);
  await db.from("payment_consents").update({ status: "cancelado" }).eq("id", p.id);
  return { ok: true };
}
