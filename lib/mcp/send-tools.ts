// Tool de ENVIO do MCP (fase 3): clinica_cobrar_documento_whatsapp. Só existe no servidor do token de envio (MCP_SEND_TOKEN).
// Fluxo em duas chamadas: sem `codigo_confirmacao` => PRÉVIA (nada é enviado) com o texto exato e um código ligado
// ao paciente, ao documento e ao modo de envio; com o código => revalida tudo, grava o log ANTES (falha fechada) e envia.
// O telefone do responsável nunca aparece na resposta.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { MISSING_DOCUMENT_TEMPLATES, type MissingDocumentKey } from "@/lib/document-request-templates";
import { recordBotMessage } from "@/lib/bot-outbound-log";
import { createAdminClient } from "@/lib/supabase/admin";
import { findOrCreateConversation, formatE164Phone } from "@/lib/twilio";
import { getWhatsAppTemplateForCategory, sendWhatsApp } from "@/lib/whatsapp";
import { isWhatsAppWindowOpen } from "@/lib/whatsapp-window";
import { auditMcp } from "./audit";
import { issueConfirmCode, verifyConfirmCode } from "./confirm-code";
import { dayStartIso, errorResult, textResult, todayYmd } from "./format";
import { resolvePatient } from "./patient-facts";
import { patientNameArg } from "./register";
import {
  buildAberturaMessage,
  buildCobrancaMessage,
  chooseSendMode,
  cooldownRemainingMs,
  dailyCapReached,
  formatRemaining,
  isPhoneOptedOut,
  isWithinBusinessHours,
  outsideHoursMessage,
  pickGuardian,
  resolveDailyCap,
  DEFAULT_MIN_GAP_HOURS,
} from "./send-guards-pure";

const TOOL = "clinica_cobrar_documento_whatsapp";
const AUDIT_ACTION = "mcp_cobrar_documento_whatsapp";
const OPENER_CATEGORY = "abertura_documentos";

const DOC_KEYS = MISSING_DOCUMENT_TEMPLATES.map((t) => t.key) as [MissingDocumentKey, ...MissingDocumentKey[]];

// O Database tipado não conhece algumas tabelas/colunas usadas aqui (whatsapp_opt_outs); mesmo atalho de lib/portal-invite.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

type Plan = {
  patientId: string;
  patientName: string;
  guardianId: string;
  guardianName: string;
  phoneE164: string;
  documento: MissingDocumentKey;
  documentoLabel: string;
  mode: "cobranca" | "abertura";
  text: string;
  templateKey: string;
  contentSid?: string;
  contentVariables?: Record<string, string>;
};

/** Valida tudo e monta o plano de envio, ou devolve o erro (já com a próxima ação, em português simples). */
async function buildPlan(args: { paciente: string; documento: MissingDocumentKey }): Promise<{ plan: Plan } | { error: string }> {
  const db = createAdminClient();
  const loose = db as unknown as Loose;
  const nowMs = Date.now();

  const found = await resolvePatient(db, args.paciente);
  if ("message" in found) return { error: found.message };
  const patient = found.patient;

  const { data: guardians, error: gErr } = await loose.from("guardians").select("id, full_name, phone, is_financial").eq("patient_id", patient.id);
  if (gErr) throw new Error(`guardians: ${gErr.message}`);
  const guardian = pickGuardian((guardians ?? []) as { id: string; full_name: string; phone: string | null; is_financial: boolean | null }[]);
  if (!guardian || !guardian.phone) {
    return { error: `${patient.full_name} não tem responsável com telefone cadastrado. Peça à recepção para completar o cadastro do responsável.` };
  }
  const phoneE164 = formatE164Phone(guardian.phone);
  if (!phoneE164) return { error: `O telefone do responsável de ${patient.full_name} está inválido. Peça à recepção para corrigir o cadastro.` };

  // 1) PARAR global
  const { data: optOuts, error: oErr } = await loose.from("whatsapp_opt_outs").select("phone_e164");
  if (oErr) throw new Error(`whatsapp_opt_outs: ${oErr.message}`);
  if (isPhoneOptedOut(phoneE164, ((optOuts ?? []) as { phone_e164: string }[]).map((r) => r.phone_e164))) {
    return { error: `${guardian.full_name} pediu para não receber mensagens (PARAR). Nada foi enviado: a recepção deve falar com a família por ligação.` };
  }

  // 2) Horário de atendimento
  const { data: hours, error: hErr } = await loose.from("clinic_business_hours").select("day_of_week, open_time, close_time").eq("clinic_id", DEV_CLINIC_ID);
  if (hErr) throw new Error(`clinic_business_hours: ${hErr.message}`);
  const rows = (hours ?? []) as { day_of_week: number; open_time: string; close_time: string }[];
  if (!isWithinBusinessHours(rows, new Date(nowMs))) return { error: outsideHoursMessage(rows) };

  // 3) Janela de 24h => cobrança (texto livre) ou, fechada, só o modelo de abertura
  const windowOpen = await isWhatsAppWindowOpen(phoneE164, nowMs);
  const mode = chooseSendMode(windowOpen, getWhatsAppTemplateForCategory(OPENER_CATEGORY));
  if ("error" in mode) return { error: mode.error };

  const cobranca = buildCobrancaMessage(args.documento, patient.full_name);
  if (!cobranca) return { error: "Documento desconhecido. Use um dos modelos listados na ferramenta." };
  const abertura = buildAberturaMessage(patient.full_name);
  const templateKey = mode.mode === "cobranca" ? cobranca.templateKey : abertura.templateKey;

  // 4) Intervalo mínimo: mesma mensagem (cobrança do documento, ou abertura) ao mesmo paciente
  const sinceIso = new Date(nowMs - DEFAULT_MIN_GAP_HOURS * 3_600_000).toISOString();
  const { data: recent, error: rErr } = await loose
    .from("messages")
    .select("sent_at")
    .eq("patient_id", patient.id)
    .eq("direction", "outbound")
    .eq("template_key", templateKey)
    .gte("sent_at", sinceIso)
    .order("sent_at", { ascending: false })
    .limit(1);
  if (rErr) throw new Error(`messages: ${rErr.message}`);
  const wait = cooldownRemainingMs((recent as { sent_at: string }[] | null)?.[0]?.sent_at, nowMs);
  if (wait > 0) {
    return {
      error:
        mode.mode === "cobranca"
          ? `Esse documento já foi cobrado de ${guardian.full_name} nas últimas 24 h. Aguarde cerca de ${formatRemaining(wait)} ou peça à recepção para acompanhar a resposta da família.`
          : `A mensagem de abertura já foi enviada a ${guardian.full_name} nas últimas 24 h. Aguarde a resposta da família (cerca de ${formatRemaining(wait)} para tentar de novo).`,
    };
  }

  // 5) Limite diário (conta os registros de auditoria do dia, inclusive envios que falharam)
  const cap = resolveDailyCap(process.env.MCP_SEND_DAILY_CAP);
  const { count, error: cErr } = await loose
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", AUDIT_ACTION)
    .gte("at", dayStartIso(todayYmd(new Date(nowMs))));
  if (cErr) throw new Error(`audit_log: ${cErr.message}`);
  if (dailyCapReached(count ?? 0, cap)) {
    return { error: `Limite diário de ${cap} mensagens pelo assistente atingido. Os envios voltam amanhã; para casos urgentes, a recepção envia pelo módulo de Atendimento.` };
  }

  return {
    plan: {
      patientId: patient.id,
      patientName: patient.full_name,
      guardianId: guardian.id,
      guardianName: guardian.full_name,
      phoneE164,
      documento: args.documento,
      documentoLabel: cobranca.label,
      mode: mode.mode,
      text: mode.mode === "cobranca" ? cobranca.text : abertura.text,
      templateKey,
      ...(mode.mode === "abertura" ? { contentSid: mode.contentSid, contentVariables: abertura.variables } : {}),
    },
  };
}

/** O código cobre paciente, documento e modo: se a janela mudar entre a prévia e a confirmação, o código deixa de valer. */
const codePayload = (p: Plan) => ({ paciente_id: p.patientId, documento: p.documento, modo: p.mode });

function previewText(p: Plan, code: string): string {
  const header = `PRÉVIA (nada foi enviado ainda)\nPara: ${p.guardianName}, responsável por ${p.patientName}\nDocumento: ${p.documentoLabel}`;
  const body =
    p.mode === "cobranca"
      ? `A conversa está dentro da janela de 24 h. Será enviada esta mensagem:\n\n${p.text}`
      : `A conversa está FORA da janela de 24 h, então não dá para enviar a cobrança agora. Será enviado o modelo de abertura (aprovado pelo WhatsApp), que pede para a família responder:\n\n${p.text}\n\nDepois que a família responder, peça a cobrança do documento de novo.`;
  return `${header}\n\n${body}\n\nMostre isto ao usuário. Só depois do "sim" dele, chame de novo com codigo_confirmacao="${code}" (vale por 5 a 10 minutos).`;
}

async function sendPlan(p: Plan): Promise<string> {
  const db = createAdminClient();
  const loose = db as unknown as Loose;

  // Falha fechada: sem o registro de auditoria, nada é enviado.
  await auditMcp(db, AUDIT_ACTION, "patients", p.patientId, null, { documento: p.documento, modo: p.mode, template_key: p.templateKey });

  const send = await sendWhatsApp({
    to: p.phoneE164,
    message: p.text,
    ...(p.contentSid ? { contentSid: p.contentSid, contentVariables: p.contentVariables } : {}),
  });

  // Registra no chat da recepção (sucesso ou falha) para a mensagem não sumir do histórico.
  let recorded = true;
  try {
    const conversation = await findOrCreateConversation({ phoneNumber: p.phoneE164, patientId: p.patientId, guardianId: p.guardianId });
    await recordBotMessage(db, {
      conversationId: conversation.id,
      body: p.text,
      messageId: send.messageId,
      deliveryStatus: send.success ? "sent" : "failed",
      columns: { patient_id: p.patientId, guardian_id: p.guardianId, template_key: p.templateKey },
      touchLastMessageAt: true,
    });
    if (send.success) {
      // Mesma regra dos envios manuais da recepção: a família vai responder com documento, quem atende é gente.
      await loose
        .from("twilio_conversations")
        .update({ status: "open", escalation_reason: null, ...(p.mode === "abertura" ? { is_bot_active: false } : {}) })
        .eq("id", conversation.id);
    }
  } catch (err) {
    recorded = false;
    console.error("[mcp]", TOOL, "falha ao registrar no chat:", err instanceof Error ? err.message : err);
  }

  if (!send.success) {
    return `NÃO FOI ENVIADO. O WhatsApp recusou a mensagem para ${p.guardianName}. Avise o usuário e peça à recepção para enviar pelo módulo de Atendimento.`;
  }
  const sent =
    p.mode === "cobranca"
      ? `Cobrança do documento "${p.documentoLabel}" enviada a ${p.guardianName} (responsável por ${p.patientName}).`
      : `Mensagem de abertura enviada a ${p.guardianName} (responsável por ${p.patientName}). A cobrança do documento só pode ser enviada depois que a família responder.`;
  return recorded ? sent : `${sent} Atenção: a mensagem foi enviada, mas não apareceu no chat da recepção; avise a recepção.`;
}

export function registerSendTools(server: McpServer): void {
  const labels = MISSING_DOCUMENT_TEMPLATES.map((t) => `${t.key} (${t.label})`).join(", ");
  const shape = {
    paciente: patientNameArg,
    documento: z.enum(DOC_KEYS).describe(`Documento que falta. Um de: ${labels}.`),
    codigo_confirmacao: z.string().min(8).max(8).optional().describe("Só envie DEPOIS de o usuário confirmar a prévia: é o código que a prévia devolveu."),
  };

  server.registerTool(
    TOOL,
    {
      title: "Cobrar documento pendente pelo WhatsApp",
      description: `Cobra de um responsável, pelo WhatsApp da clínica, um documento que falta no pedido de autorização (modelos fixos; não existe texto livre). Respeita PARAR, horário de atendimento, intervalo de 24 h por documento e limite diário.
ENVIO: primeiro chame sem 'codigo_confirmacao' para ver a prévia (nada é enviado), mostre ao usuário e só depois do "sim" dele chame de novo com o código da prévia. Se a conversa estiver fora da janela de 24 h, só vai o modelo de abertura e a cobrança fica para depois da resposta da família.`,
      inputSchema: z.strictObject(shape),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async (args: any) => {
      const confirmed = Boolean(args.codigo_confirmacao);
      console.log(JSON.stringify({ mcp_tool: TOOL, write: true, confirmed })); // nunca os argumentos: têm nome de paciente
      try {
        const secret = process.env.MCP_SEND_TOKEN ?? "";
        const built = await buildPlan({ paciente: args.paciente, documento: args.documento });
        if ("error" in built) return errorResult(built.error);
        const plan = built.plan;

        if (!confirmed) return textResult(previewText(plan, issueConfirmCode(secret, TOOL, codePayload(plan))));

        if (!verifyConfirmCode(secret, args.codigo_confirmacao, TOOL, codePayload(plan))) {
          return errorResult("Código de confirmação inválido ou vencido, ou a situação da conversa mudou. Nada foi enviado: chame a ferramenta sem código para gerar uma nova prévia e mostre ao usuário.");
        }
        return textResult(await sendPlan(plan));
      } catch (e) {
        console.error("[mcp]", TOOL, e instanceof Error ? e.message : e);
        return errorResult(`Não consegui enviar agora (${TOOL}). Nada foi enviado; tente de novo em instantes.`);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
  );
}
