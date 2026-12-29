/**
 * Follow-up do lead do atendimento particular (I/O). A regra de quando mandar
 * está em lib/consultive-sales-pure.ts (`nextFollowUp`); aqui ficam a busca das
 * conversas, a escrita da mensagem pela IA (com reserva fixa) e o envio.
 *
 * Quem recebe: conversa aberta, com o bot ligado, sem paciente vinculado, cuja
 * última mensagem é do bot numa etapa do particular (menu, valores, "como
 * funciona", coleta de dados ou conversa consultiva) e a família está calada há
 * 3h (1º toque) ou 21h depois do 1º toque (2º e último). Tudo dentro da janela
 * de 24h do WhatsApp, entre 8h e 20h no horário da clínica. Escalou, encerrou,
 * a equipe escreveu ou a família respondeu: não entra.
 *
 * Chamado a cada 30 min pelo pg_cron (migration 20261219200000). Desliga com
 * PARTICULAR_FOLLOWUP_DISABLED=1 ou com a chave geral do bot.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { hourInTimeZone } from "@/lib/timezone";
import { stripDiminutives, PERSONA_BLOCK } from "@/lib/bot-persona-pure";
import { loadGuardianAddressBlock } from "@/lib/guardian-address";
import { generateChatResponse, isChatAiConfigured } from "@/lib/chat-llm";
import { sendWhatsApp } from "@/lib/whatsapp";
import { recordBotMessage } from "@/lib/bot-outbound-log";
import {
  FOLLOWUP_1_AFTER_MS,
  FOLLOWUP_1_INTENT,
  FOLLOWUP_2_INTENT,
  FOLLOWUP_FALLBACK,
  FOLLOWUP_WINDOW_LIMIT_MS,
  buildFollowUpInstruction,
  nextFollowUp,
} from "@/lib/consultive-sales-pure";

const HISTORY_LIMIT = 12;
/** Teto por execução: protege a cota da IA e da Twilio se algo sair do esperado. */
const MAX_PER_TICK = 30;

type Candidate = { id: string; phone_number: string; guardian_id: string | null; last_inbound_at: string };
type LastMessage = { conversation_id: string; sender_type: string; intent: string | null; sent_at: string };

function stripCodeFence(raw: string): string {
  return raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
}

async function writeFollowUp(conversationId: string, stage: 1 | 2, guardianId: string | null, phone: string): Promise<string | null> {
  if (!isChatAiConfigured()) return FOLLOWUP_FALLBACK[stage];
  const admin = createAdminClient();
  const [{ data }, addressBlock] = await Promise.all([
    admin
      .from("messages")
      .select("body, sender_type, sent_at")
      .eq("conversation_id", conversationId)
      .eq("channel", "whatsapp")
      .not("body", "is", null)
      .order("sent_at", { ascending: false })
      .limit(HISTORY_LIMIT),
    loadGuardianAddressBlock(guardianId, phone),
  ]);
  const conversationHistory = (data ?? [])
    .reverse()
    .map((m) => ({ role: (m.sender_type === "user" ? "user" : "model") as "user" | "model", content: m.sender_type === "user" ? (m.body ?? "") : stripDiminutives(m.body ?? "") }))
    .filter((m) => m.content.trim().length > 0)
    // Mesmo formato pedido no prompt: em texto corrido a IA imitava o histórico e saía sem JSON.
    .map((m) => (m.role === "model" ? { ...m, content: JSON.stringify({ resposta: m.content }) } : m));

  const ai = await generateChatResponse({
    prompt: "(a família não respondeu; escreva o follow-up)",
    systemInstruction: buildFollowUpInstruction(stage, PERSONA_BLOCK, addressBlock),
    conversationHistory,
    temperature: 0.6,
    jsonMode: true,
    feature: "faq_whatsapp",
  });
  if (!ai.success || !ai.text) return FOLLOWUP_FALLBACK[stage];
  try {
    const parsed = JSON.parse(stripCodeFence(ai.text)) as { resposta?: unknown };
    // Resposta vazia = a família já tinha recusado: não manda nada.
    return typeof parsed.resposta === "string" ? stripDiminutives(parsed.resposta.trim()) || null : FOLLOWUP_FALLBACK[stage];
  } catch {
    return FOLLOWUP_FALLBACK[stage];
  }
}

export async function tickParticularFollowUps(nowMs: number = Date.now()): Promise<{ checked: number; sent: number; skipped: number }> {
  if (process.env.PARTICULAR_FOLLOWUP_DISABLED === "1") return { checked: 0, sent: 0, skipped: 0 };
  const { getChatbotSettings } = await import("./twilio-faq-bot");
  if (!(await getChatbotSettings(DEV_CLINIC_ID)).botEnabled) return { checked: 0, sent: 0, skipped: 0 };

  const localHour = hourInTimeZone(new Date(nowMs).toISOString(), CLINIC_TIMEZONE);
  const admin = createAdminClient();

  const { data: convs } = await admin
    .from("twilio_conversations")
    .select("id, phone_number, guardian_id, last_inbound_at")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("status", "open")
    .eq("is_bot_active", true)
    .is("patient_id", null)
    .gte("last_inbound_at", new Date(nowMs - FOLLOWUP_WINDOW_LIMIT_MS).toISOString())
    .lte("last_inbound_at", new Date(nowMs - FOLLOWUP_1_AFTER_MS).toISOString())
    .limit(200);
  const candidates = (convs ?? []) as Candidate[];
  if (candidates.length === 0) return { checked: 0, sent: 0, skipped: 0 };

  // Última mensagem de cada conversa numa consulta só (sem N+1).
  const { data: msgs } = await admin
    .from("messages")
    .select("conversation_id, sender_type, intent, sent_at")
    .in("conversation_id", candidates.map((c) => c.id))
    .eq("channel", "whatsapp")
    .gte("sent_at", new Date(nowMs - FOLLOWUP_WINDOW_LIMIT_MS).toISOString())
    .order("sent_at", { ascending: false });
  const lastByConversation = new Map<string, LastMessage>();
  for (const m of (msgs ?? []) as LastMessage[]) {
    if (!lastByConversation.has(m.conversation_id)) lastByConversation.set(m.conversation_id, m);
  }

  let sent = 0;
  let skipped = 0;
  for (const c of candidates) {
    if (sent >= MAX_PER_TICK) break;
    const last = lastByConversation.get(c.id);
    const stage = nextFollowUp({
      lastInboundAtMs: Date.parse(c.last_inbound_at),
      lastSender: last?.sender_type ?? null,
      lastBotIntent: last?.intent ?? null,
      nowMs,
      localHour,
    });
    if (!stage) continue;

    const text = await writeFollowUp(c.id, stage, c.guardian_id, c.phone_number);
    if (!text) {
      skipped++;
      continue;
    }
    const send = await sendWhatsApp({ to: c.phone_number, message: text });
    try {
      await recordBotMessage(admin, {
        conversationId: c.id,
        body: text,
        messageId: send.messageId,
        deliveryStatus: send.success ? "sent" : "failed",
        columns: { guardian_id: c.guardian_id, intent: stage === 1 ? FOLLOWUP_1_INTENT : FOLLOWUP_2_INTENT },
        touchLastMessageAt: true,
      });
    } catch (err) {
      console.error("[Particular Follow-up] Falha ao registrar mensagem:", err);
    }
    if (send.success) sent++;
    else skipped++;
  }
  return { checked: candidates.length, sent, skipped };
}
