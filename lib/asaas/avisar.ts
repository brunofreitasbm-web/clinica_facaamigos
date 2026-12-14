// Só servidor. Envia um aviso da régua de cobrança por WhatsApp, no máximo uma vez por (fatura, tipo).
import { createAdminClient } from "@/lib/supabase/admin";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { getWhatsAppTemplateForCategory, sendWhatsApp } from "@/lib/whatsapp";
import { CATEGORIA_AVISO, textoAviso, variaveisAviso } from "./mensagem-pure";
import type { Aviso } from "./regua-pure";

export type ResultadoAviso = { ok: true; jaEnviado?: boolean } | { ok: false; erro: string };

const admin = () => createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Aviso interno: a fatura passou de 7 dias de atraso e aparece como "escalada" na fila da supervisão. */
async function registrarEscalonamento(invoiceId: string): Promise<ResultadoAviso> {
  const { error } = await admin().from("invoice_reminders").upsert(
    { invoice_id: invoiceId, kind: "d+7_escalar", channel: "equipe", status: "enviado", sent_at: new Date().toISOString() },
    { onConflict: "invoice_id,kind", ignoreDuplicates: true },
  );
  return error ? { ok: false, erro: "Não foi possível registrar o escalonamento." } : { ok: true };
}

/**
 * `forcar` = botão "Reenviar link": ignora o histórico e manda o aviso adequado ao momento
 * (emitida/lembrete/atraso); só registra se ainda não havia registro desse aviso.
 */
export async function enviarAviso(invoiceId: string, tipo: Aviso, opcoes: { forcar?: boolean } = {}): Promise<ResultadoAviso> {
  if (tipo === "d+7_escalar") return registrarEscalonamento(invoiceId);

  const categoria = CATEGORIA_AVISO[tipo]!;
  const contentSid = getWhatsAppTemplateForCategory(categoria);
  if (!contentSid) return { ok: false, erro: "Modelo de mensagem de cobrança ainda não aprovado no WhatsApp." };

  const db = admin();
  const { data: fatura } = await db
    .from("contract_invoices")
    .select("id, amount, due_date, status, invoice_url, boleto_url, asaas_payment_id, patient_contracts!inner(patients!inner(id, full_name))")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!fatura) return { ok: false, erro: "Fatura não encontrada." };
  if (fatura.status === "pago" || fatura.status === "cancelado") return { ok: false, erro: "Esta fatura já foi paga ou cancelada." };
  const link: string | null = fatura.invoice_url ?? fatura.boleto_url;
  if (!fatura.asaas_payment_id || !link) return { ok: false, erro: "Gere o boleto antes de enviar o link." };

  if (!opcoes.forcar) {
    const { data: previo } = await db.from("invoice_reminders").select("status, attempted_at").eq("invoice_id", invoiceId).eq("kind", tipo).maybeSingle();
    if (previo?.status === "enviado") return { ok: true, jaEnviado: true };
    // Falha recente não tenta de novo na rodada seguinte (evita martelar o WhatsApp a cada 15 min).
    if (previo && Date.now() - Date.parse(previo.attempted_at) < 6 * 60 * 60 * 1000) return { ok: false, erro: "Nova tentativa em algumas horas." };
  }

  const paciente = fatura.patient_contracts.patients;
  const { data: responsaveis } = await db.from("guardians").select("full_name, phone, is_financial").eq("patient_id", paciente.id);
  type Resp = { full_name: string | null; phone: string | null; is_financial: boolean | null };
  const comTelefone = ((responsaveis ?? []) as Resp[]).filter((g) => (g.phone ?? "").replace(/\D/g, "").length >= 10);
  const responsavel = pickFinancialOrFirst(comTelefone);
  // Envio manual só registra o que deu certo e sem sobrescrever: a régua não repete um aviso que a equipe já mandou.
  const gravar = (campos: Record<string, unknown>) =>
    opcoes.forcar && campos.status !== "enviado"
      ? Promise.resolve()
      : db
          .from("invoice_reminders")
          .upsert(
            { invoice_id: invoiceId, kind: tipo, channel: "whatsapp", attempted_at: new Date().toISOString(), ...campos },
            { onConflict: "invoice_id,kind", ignoreDuplicates: !!opcoes.forcar },
          );

  if (!responsavel) {
    await gravar({ status: "sem_telefone", error: "Responsável sem telefone" });
    return { ok: false, erro: `Falta o telefone do responsável de ${paciente.full_name}. Complete o cadastro.` };
  }

  const dados = { responsavel: responsavel.full_name, crianca: paciente.full_name, valor: Number(fatura.amount), vencimento: fatura.due_date, link };
  const r = await sendWhatsApp({ to: responsavel.phone!, message: textoAviso(tipo, dados), contentSid, contentVariables: variaveisAviso(dados) });
  if (!r.success) {
    await gravar({ status: "falhou", error: r.error ?? "Falha no envio" });
    return { ok: false, erro: "O WhatsApp não aceitou o envio. Tente de novo mais tarde." };
  }
  await gravar({ status: "enviado", error: null, sent_at: new Date().toISOString() });
  return { ok: true };
}
