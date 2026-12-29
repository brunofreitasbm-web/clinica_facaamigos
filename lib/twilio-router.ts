import { DEV_CLINIC_ID } from "@/lib/constants";
import { CLINIC_NAME } from "@/lib/clinic-identity";
import { isStopMessage } from "@/lib/portal-invite-pure";
import {
  AUDIO_NOT_SUPPORTED_REPLY,
  collectMediaItems,
  isAudioOnlyMessage,
} from "@/lib/whatsapp-media-pure";
import {
  SITE_PREFILL_REPLIES,
  detectSitePrefill,
  isPureGreeting,
  sitePrefillIntent,
} from "@/lib/greeting-pure";
import { decideMenuReset, isInactiveForMenuReset } from "@/lib/menu-reset-pure";
import { detectHumanRequest } from "@/lib/human-request-pure";
import { resetChatbotSession } from "@/lib/chatbot-session";
import {
  buildMessagePreview,
  findOrCreateConversation,
  formatE164Phone,
  resolvePatientFromPhone,
} from "@/lib/twilio";
import {
  checkAwaitingAttachmentDirectly,
  hasRecentOutbound,
  lastClinicOutboundAt,
  notifyStaff,
  readSessionStep,
} from "@/lib/twilio-router-readers";
import type { createAdminClient } from "@/lib/supabase/admin";

export type IncomingMessageParams = {
  from: string;
  body: string;
  mediaUrl0?: string;
  mediaContentType0?: string;
  /** Todos os anexos da mensagem (NumMedia/MediaUrl{i}), não só o primeiro —
   * usado pela mídia "a frio" e pelo bot de anamnese, que guarda todos os
   * anexos da etapa. Opcional: quem chama sem media (ex.: o painel de teste
   * do chatbot) simplesmente não aciona esse fluxo. */
  media?: { url: string; contentType?: string }[];
  /** SID da mensagem (MessageSid) que a Twilio manda no webhook — usado para
   * deduplicar reentregas: quando o processamento (Gemini incluso) passa dos
   * ~15s de timeout do webhook, a Twilio reenvia a MESMA mensagem, e sem
   * dedupe ela era processada (e respondida) duas vezes. Opcional: quem
   * chama sem SID (painel de teste) não passa pela checagem. */
  messageSid?: string;
  /** `ButtonPayload`/`ListId` da Twilio: resposta por toque em botão ou item de lista. */
  buttonPayload?: string;
  listId?: string;
};

export type IncomingReply = { replyMessage: string; intent: string; concluded?: boolean };

type Conversation = Awaited<ReturnType<typeof findOrCreateConversation>>;

type RouterCtx = {
  input: IncomingMessageParams;
  phone: string;
  supabase: ReturnType<typeof createAdminClient>;
  conversation: Conversation;
  conversationId: string;
  patientId: string | null;
  guardianId: string | null;
  conversationKind: "lead" | "patient";
  hasMedia: boolean;
  stepBeforeBots: string;
};

type Stage = {
  /** Rótulo do log de erro: com ele a falha do estágio só é registrada e o próximo roda. */
  guard?: string;
  run: (ctx: RouterCtx) => Promise<IncomingReply | void>;
};

const FALLBACK_SHORT_REPLY = "Não consegui responder agora. 💙 Para ver as opções, responda *MENU*.";

const MENU_INTENT = "menu_inicial";

async function registerOptOut(phone: string): Promise<void> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (createAdminClient() as any)
      .from("whatsapp_opt_outs")
      .upsert({ phone_e164: phone.replace(/\D/g, ""), source: "resposta_parar" }, { onConflict: "phone_e164", ignoreDuplicates: true });
  } catch (err) {
    console.error("[Twilio] Falha ao registrar opt-out:", err);
  }
}

/**
 * Resolve/cria a conversa e grava a mensagem recebida ANTES de qualquer bot.
 * Roda para todo mundo, não só para quem já é paciente: número sem cadastro abre
 * uma conversa `kind='lead'`, para a recepção ver quem procurou a clínica.
 */
async function openConversation(input: IncomingMessageParams, phone: string): Promise<RouterCtx | IncomingReply> {
  const { body, mediaUrl0, media, messageSid } = input;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  const resolved = await resolvePatientFromPhone(phone);
  const patientId = resolved?.patientId ?? null;
  const guardianId = resolved?.guardianId ?? null;
  const conversation = await findOrCreateConversation({
    phoneNumber: phone,
    patientId,
    guardianId: resolved?.guardianId,
  });

  // Dedupe: índice único parcial idx_messages_twilio_sid. Se a Twilio já entregou
  // este SID (reenvio por timeout), aborta sem tocar unread_count nem rodar bot,
  // mas ainda responde 200 (evita nova reentrega).
  const { error: insertError } = await supabase.from("messages").insert({
    patient_id: resolved?.patientId ?? null,
    guardian_id: resolved?.guardianId ?? null,
    conversation_id: conversation.id,
    sender_type: "user",
    channel: "whatsapp",
    direction: "inbound",
    body,
    media_url: mediaUrl0 || null,
    sent_at: new Date().toISOString(),
    twilio_sid: messageSid || null,
  });

  if (insertError) {
    // 23505 = unique_violation (Postgres) — reentrega da mesma mensagem.
    if (insertError.code === "23505") return { replyMessage: "", intent: "duplicate_delivery" };
    throw insertError;
  }

  const hasMedia = Boolean(media && media.length > 0);
  const nowIso = new Date().toISOString();
  await supabase
    .from("twilio_conversations")
    .update({
      last_message_at: nowIso,
      // Só mensagem do CONTATO conta pra janela de serviço de 24h do WhatsApp.
      last_inbound_at: nowIso,
      last_message_preview: buildMessagePreview(body, Boolean(mediaUrl0 || hasMedia)),
      // Conversa encerrada volta para a fila quando o contato escreve de novo.
      ...(conversation.status === "closed" ? { status: "open" } : {}),
    })
    .eq("id", conversation.id);
  // Incremento atômico (increment_conversation_unread): ler e escrever em dois
  // passos perdia incrementos quando duas mensagens chegavam quase juntas.
  await supabase.rpc("increment_conversation_unread", { p_conversation_id: conversation.id });

  return {
    input,
    phone,
    supabase,
    conversation,
    conversationId: conversation.id,
    patientId,
    guardianId,
    conversationKind: conversation.kind === "patient" ? "patient" : "lead",
    hasMedia,
    stepBeforeBots: "",
  };
}

async function mirrorIfPatient(ctx: RouterCtx): Promise<void> {
  const { from, media } = ctx.input;
  if (!ctx.hasMedia || !ctx.patientId || !media) return;
  const { mirrorWhatsappMediaToPatient } = await import("./whatsapp-cold-media");
  await mirrorWhatsappMediaToPatient({ from, media });
}

// Reinício do menu após 48 h de silêncio do contato: descarta a sessão de fluxo
// esquecida e manda o menu do zero, valendo também para paciente. Só reinicia
// quando a pessoa começa do zero (decideMenuReset): toque em botão/lista, ou
// texto logo depois de mensagem da clínica, é RESPOSTA a nós e segue o fluxo.
// `conversation.last_inbound_at` ainda é o da mensagem ANTERIOR.
const menuResetStage: Stage = {
  guard: "[Twilio Menu Reset Error]:",
  async run(ctx) {
    const { conversation, supabase, phone, input } = ctx;
    if (!conversation.is_bot_active || ctx.hasMedia || !isInactiveForMenuReset(conversation.last_inbound_at, Date.now())) return;
    const { getChatbotSettings } = await import("./twilio-faq-bot");
    if (!(await getChatbotSettings(DEV_CLINIC_ID)).botEnabled) return;
    const { data: session } = await supabase
      .from("chatbot_sessions")
      .select("current_step, flow, updated_at")
      .eq("phone_number", phone)
      .maybeSingle();
    const decision = decideMenuReset({
      previousInboundAt: conversation.last_inbound_at,
      lastClinicOutboundAt: await lastClinicOutboundAt(ctx.conversationId),
      hasInteractiveReply: Boolean(input.buttonPayload || input.listId),
      session,
      sessionUpdatedAt: session?.updated_at ?? null,
      nowMs: Date.now(),
    });
    if (decision.discardSession) await resetChatbotSession(supabase, phone, "full");
    if (decision.sendMenu) {
      const { sendMainMenu } = await import("./welcome-menu");
      const menu = await sendMainMenu({ phone, conversationId: ctx.conversationId });
      return { intent: MENU_INTENT, replyMessage: menu.replyMessage };
    }
  },
};

// Guarda a etapa da sessão antes dos bots 0.6/0.65: eles "engolem" a mídia de
// quem já é paciente e respondem antes da ingestão a frio, então ela é espelhada
// na aba Documentos. Exceção: `intake_awaiting_documents` — ali o arquivo é do
// lead e só entra no prontuário depois da aprovação da supervisão.
const sessionSnapshotStage: Stage = {
  async run(ctx) {
    ctx.stepBeforeBots = ctx.hasMedia && ctx.patientId ? await readSessionStep(ctx.phone) : "";
  },
};

// Bot de acolhimento de plano de saúde: roda antes da ingestão genérica porque os
// documentos que coleta (laudo/guia) têm destino próprio e resposta guiada. Roda
// mesmo com humano na conversa: o documento precisa entrar na fila de qualquer forma.
const intakeStage: Stage = {
  guard: "[Twilio Intake Bot Error]:",
  async run(ctx) {
    const { from, body, media } = ctx.input;
    const { processIntakeBotStep } = await import("./twilio-intake-bot");
    const result = await processIntakeBotStep({ from, body, media });
    if (!result.handled) return;
    if (ctx.stepBeforeBots !== "intake_awaiting_documents") await mirrorIfPatient(ctx);
    return { intent: "acolhimento_plano_saude", replyMessage: result.replyMessage };
  },
};

// Oferta automática de horários da 1ª avaliação. Também roda com humano na
// conversa: a sessão só existe enquanto a oferta está viva.
const evaluationOfferStage: Stage = {
  guard: "[Twilio Evaluation Offer Bot Error]:",
  async run(ctx) {
    const { from, body, buttonPayload, listId } = ctx.input;
    const { processEvaluationOfferStep } = await import("./evaluation-offer");
    const result = await processEvaluationOfferStep({ from, body, buttonPayload, listId });
    if (!result.handled) return;
    await mirrorIfPatient(ctx);
    return { intent: "oferta_primeira_avaliacao", replyMessage: result.replyMessage };
  },
};

// Resposta à pesquisa de satisfação (espaço e equipe) enviada pelo disparo retroativo
// ou pelo fluxo de avaliação. Roda depois dos bots com sessão própria (não rouba o
// "1 a 5" de um menu em andamento) e antes da mídia a frio e do gate humano.
const npsReplyStage: Stage = {
  guard: "[Twilio NPS Reply Error]:",
  async run(ctx) {
    const { handleNpsReply } = await import("./nps-whatsapp-reply");
    const result = await handleNpsReply({
      supabase: ctx.supabase,
      guardianId: ctx.guardianId,
      body: ctx.input.body,
      buttonPayload: ctx.input.buttonPayload,
      hasMedia: ctx.hasMedia,
    });
    if (!result.handled) return;
    await mirrorIfPatient(ctx);
    return { intent: result.intent, replyMessage: result.replyMessage };
  },
};

// Mídia "a frio": TODA foto/PDF que nenhum bot espera é guardada, mesmo com humano
// na conversa (aí em silêncio). As etapas em que outro bot espera o anexo seguem
// para o bot dono.
const coldMediaStage: Stage = {
  guard: "[Twilio Cold Media Ingest Error]:",
  async run(ctx) {
    const { from, body, media } = ctx.input;
    if (!media || media.length === 0) return;
    const awaitingAttachmentDirectly = await checkAwaitingAttachmentDirectly(ctx.phone);
    const { handleColdWhatsappMedia } = await import("./whatsapp-cold-media");
    const cold = await handleColdWhatsappMedia({
      from,
      body,
      media,
      botActive: ctx.conversation.is_bot_active,
      awaitingAttachmentDirectly,
      knownPatient: Boolean(ctx.patientId),
    });
    if (cold) return { intent: "cadastro_documentos", replyMessage: cold.replyMessage };
  },
};

// Resposta ao convite "quer continuar de onde paramos?" (cron handoff-resume): vem
// ANTES do gate humano porque o bot ainda está desligado quando o lead responde.
const handoffResumeStage: Stage = {
  guard: "[Twilio Handoff Resume Reply Error]:",
  async run(ctx) {
    const { body } = ctx.input;
    if (ctx.hasMedia || !body.trim()) return;
    const { handleResumeReply } = await import("./handoff-resume");
    const resumed = await handleResumeReply({ conversationId: ctx.conversationId, phone: ctx.phone, body });
    if (resumed?.handled) return { intent: resumed.intent, replyMessage: resumed.replyMessage };
  },
};

// Com humano na conversa o bot só responde FATO fixo (endereço/horário do
// clinic_faq). O bot continua pausado e a equipe segue avisada.
const humanHandlingStage: Stage = {
  async run(ctx) {
    if (ctx.conversation.is_bot_active) return;
    await notifyStaff(ctx.conversationId);
    try {
      const { getChatbotSettings, answerFixedFactWhileHumanHandling } = await import("./twilio-faq-bot");
      if ((await getChatbotSettings(DEV_CLINIC_ID)).botEnabled) {
        const fact = await answerFixedFactWhileHumanHandling({
          body: ctx.input.body,
          conversationId: ctx.conversationId,
          conversationKind: ctx.conversationKind,
        });
        if (fact) return fact;
      }
    } catch (err) {
      console.error("[Twilio Fixed Fact While Human Error]:", err);
    }
    return { replyMessage: "", intent: "human_handled" };
  },
};

// Chave-geral do bot (aba Chatbot > Configurações): pausa TODO o atendimento
// automático, como o toggle por conversa. Documentos e acolhimento já foram
// tratados antes deste ponto.
const botEnabledStage: Stage = {
  async run(ctx) {
    const { getChatbotSettings } = await import("./twilio-faq-bot");
    const settings = await getChatbotSettings(DEV_CLINIC_ID);
    if (settings.botEnabled) return;
    await notifyStaff(ctx.conversationId);
    return { replyMessage: "", intent: "human_handled" };
  },
};

// Nota de voz: nenhum canal transcreve áudio, então a mensagem morreria em
// silêncio no FAQ com `body` vazio.
const audioStage: Stage = {
  async run(ctx) {
    const { media, mediaUrl0, mediaContentType0, body } = ctx.input;
    const items = collectMediaItems({ media, mediaUrl0, mediaContentType0 });
    if (isAudioOnlyMessage(items, body)) return { intent: "audio_nao_suportado", replyMessage: AUDIO_NOT_SUPPORTED_REPLY };
  },
};

// Menu inicial: escolha numa lista/botão, VOLTAR e MENU. Só age com o telefone
// fora de outro fluxo do bot. Falha aqui segue para os demais bots.
const welcomeMenuStage: Stage = {
  guard: "[Twilio Welcome Menu Error]:",
  async run(ctx) {
    if (ctx.hasMedia) return;
    const { from, body, listId, buttonPayload } = ctx.input;
    const { processWelcomeMenuStep } = await import("./welcome-menu");
    const result = await processWelcomeMenuStep({ from, body, listId, buttonPayload, conversationId: ctx.conversationId });
    if (result.handled) return { intent: result.intent, replyMessage: result.replyMessage };
  },
};

const absenceStage: Stage = {
  guard: "[Twilio Absence Bot Error]:",
  async run(ctx) {
    const { processAbsenceBotStep } = await import("./twilio-absence-bot");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const sessionRes = await createAdminClient().from("chatbot_sessions").select("current_step, collected_data").eq("phone_number", ctx.phone).maybeSingle();
    if (!sessionRes.data || !sessionRes.data.current_step?.startsWith("absence_")) return;
    const result = await processAbsenceBotStep(ctx.phone, ctx.input.body, sessionRes.data);
    if (result.handled) return { intent: "remarcacao_falta", replyMessage: result.replyMessage };
  },
};

// Pré-anamnese assíncrona: só "pega" a mensagem se o telefone já estiver numa
// sessão pre_anamnesis_* (cada telefone tem um único fluxo ativo em chatbot_sessions).
const preAnamnesisStage: Stage = {
  guard: "[Twilio Pre-Anamnesis Bot Error]:",
  async run(ctx) {
    const { from, body, buttonPayload } = ctx.input;
    const { processPreAnamnesisStep } = await import("./twilio-preanamnesis-bot");
    const result = await processPreAnamnesisStep({ from, body, buttonPayload });
    if (result.handled) return { intent: "pre_anamnese_assincrona", replyMessage: result.replyMessage };
  },
};

const anamnesisStage: Stage = {
  guard: "[Twilio Anamnesis Bot Error]:",
  async run(ctx) {
    const { from, body, mediaUrl0, mediaContentType0, media } = ctx.input;
    const { processAnamnesisChatbotStep } = await import("./twilio-anamnesis-bot");
    const result = await processAnamnesisChatbotStep({
      from,
      body,
      mediaUrl0,
      mediaContentType0,
      media,
      conversationId: ctx.conversationId,
    });
    if (!result.handled) return;
    if (result.escalate && ctx.conversationId) {
      const { escalateConversation } = await import("./twilio-faq-bot");
      await escalateConversation(ctx.conversationId, "pediu_humano", result.resume ?? null);
    }
    return { intent: result.intent ?? "agendamento_anamnese", replyMessage: result.replyMessage };
  },
};

// Pedido de atendente em frase solta, sem depender da IA. Vem antes do menu e só
// vale para texto — anexo segue para o bot dono do documento.
const humanRequestStage: Stage = {
  guard: "[Twilio Human Request Error]:",
  async run(ctx) {
    if (ctx.hasMedia || !detectHumanRequest(ctx.input.body)) return;
    const { escalateConversation, isWithinBusinessHoursNow, OUT_OF_HOURS_ESCALATION_SUFFIX } = await import("./twilio-faq-bot");
    await escalateConversation(ctx.conversationId, "pediu_humano", null);
    const open = await isWithinBusinessHoursNow(DEV_CLINIC_ID);
    return {
      intent: "pediu_humano",
      replyMessage:
        "Certo! 💙 Chamei a nossa equipe, que continua o atendimento por aqui em horário comercial." +
        (open ? "" : OUT_OF_HOURS_ESCALATION_SUFFIX),
    };
  },
};

// Lista de espera do IASEP: resposta ao aviso abaixo. "1" (ou "lista de espera")
// pede os dados da criança; a mensagem seguinte entra na lista que a recepção vê
// em /recepcao/lista-espera. Só age logo depois do aviso ou do pedido de dados,
// então quem está em outro ponto da conversa segue como antes.
const iasepWaitlistStage: Stage = {
  guard: "[Twilio IASEP Waitlist Error]:",
  async run(ctx) {
    if (ctx.hasMedia) return;
    const {
      IASEP_WAITLIST_ASK_INTENT,
      IASEP_WAITLIST_ASK_REPLY,
      IASEP_WAITLIST_DONE_INTENT,
      IASEP_WAITLIST_DONE_REPLY,
      IASEP_WAITLIST_PLAN,
      decideIasepWaitlistStepFromRecent,
    } = await import("./iasep-agenda-notice-pure");

    const { data: last } = await ctx.supabase
      .from("messages")
      .select("intent")
      .eq("conversation_id", ctx.conversationId)
      .eq("direction", "outbound")
      .eq("sender_type", "bot")
      .order("sent_at", { ascending: false })
      .limit(3);
    // Olha as 3 últimas: o "1" ainda vale se o FAQ ou a IA responderam algo entre o aviso e ele.
    const recent = ((last ?? []) as { intent?: string | null }[]).map((m) => m.intent ?? null);
    const step = decideIasepWaitlistStepFromRecent(recent, ctx.input.body);
    if (!step) return;
    if (step === "ask") return { intent: IASEP_WAITLIST_ASK_INTENT, replyMessage: IASEP_WAITLIST_ASK_REPLY };

    const saved = await saveWaitlistEntry(ctx, IASEP_WAITLIST_PLAN, ctx.input.body.trim());
    if (!saved) {
      // Sem a lista (tabela ausente ou erro), a família não pode se perder: vai para a
      // fila de Conversas com o motivo "lista de espera".
      const { escalateConversation } = await import("./twilio-faq-bot");
      await escalateConversation(ctx.conversationId, "lista_espera", null);
    }
    return { intent: IASEP_WAITLIST_DONE_INTENT, replyMessage: IASEP_WAITLIST_DONE_REPLY };
  },
};

/** Grava (ou completa) a família na lista de espera. false se não conseguiu gravar. */
async function saveWaitlistEntry(ctx: RouterCtx, plan: string, details: string): Promise<boolean> {
  // whatsapp_waitlist ainda não está em database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = ctx.supabase as any;
  const clinicId = (ctx.conversation as { clinic_id?: string | null }).clinic_id ?? DEV_CLINIC_ID;
  const phone = ctx.phone.replace(/\D/g, "");
  const { data: existing, error: readError } = await db
    .from("whatsapp_waitlist")
    .select("id, details")
    .eq("clinic_id", clinicId)
    .eq("phone_e164", phone)
    .eq("plan_label", plan)
    .eq("status", "aguardando")
    .limit(1);
  if (readError) {
    console.error("[Twilio IASEP Waitlist Read Error]:", readError);
    return false;
  }
  const row = existing?.[0] as { id: string; details: string } | undefined;
  const { error } = row
    ? await db
        .from("whatsapp_waitlist")
        .update({ details: `${row.details}\n${details}`, conversation_id: ctx.conversationId, updated_at: new Date().toISOString() })
        .eq("id", row.id)
    : await db.from("whatsapp_waitlist").insert({
        clinic_id: clinicId,
        conversation_id: ctx.conversationId,
        phone_e164: phone,
        plan_label: plan,
        details,
      });
  if (error) {
    console.error("[Twilio IASEP Waitlist Write Error]:", error);
    return false;
  }
  return true;
}

// Plano IASEP: a agenda do convênio está lotada, então quem cita o plano (ou já tem
// a conversa ligada a ele) recebe o aviso na hora, uma vez por conversa. Vem antes
// da saudação e do FAQ, que responderiam "atendemos, responda AGENDAR".
const iasepNoticeStage: Stage = {
  guard: "[Twilio IASEP Notice Error]:",
  async run(ctx) {
    const { IASEP_NOTICE_INTENT, IASEP_NOTICE_REPLY, isIasepInsurerName, isIasepNoticeActive, mentionsIasep } =
      await import("./iasep-agenda-notice-pure");
    if (ctx.hasMedia || !isIasepNoticeActive(new Date())) return;

    let isIasep = mentionsIasep(ctx.input.body);
    const insurerId = (ctx.conversation as { insurer_id?: string | null }).insurer_id ?? null;
    if (!isIasep && insurerId) {
      const { data } = await ctx.supabase.from("insurers").select("name").eq("id", insurerId).maybeSingle();
      isIasep = isIasepInsurerName(data?.name);
    }
    // Paciente cadastrado com IASEP, mesmo que a conversa ainda não esteja ligada ao convênio.
    if (!isIasep && ctx.patientId) {
      const { data } = await ctx.supabase
        .from("patient_insurance")
        .select("is_private, insurers(name)")
        .eq("patient_id", ctx.patientId);
      isIasep = ((data ?? []) as { is_private?: boolean | null; insurers?: { name?: string | null } | { name?: string | null }[] | null }[]).some(
        (row) => {
          const insurer = Array.isArray(row.insurers) ? row.insurers[0] : row.insurers;
          return !row.is_private && isIasepInsurerName(insurer?.name);
        },
      );
    }
    if (!isIasep) return;

    const { data: alreadySent } = await ctx.supabase
      .from("messages")
      .select("id")
      .eq("conversation_id", ctx.conversationId)
      .eq("direction", "outbound")
      .eq("intent", IASEP_NOTICE_INTENT)
      .limit(1);
    if ((alreadySent?.length ?? 0) > 0) return;

    // Quem respondeu "IASEP" à pergunta do plano sai do AGENDAR: a conversa segue na lista de espera e a
    // próxima mensagem ("obrigada") não pode ser lida como nome de plano.
    await ctx.supabase
      .from("chatbot_sessions")
      .update({ current_step: "idle", collected_data: {}, updated_at: new Date().toISOString() })
      .eq("phone_number", ctx.phone)
      .in("current_step", ["awaiting_plan", "awaiting_payment_mode"]);

    return { intent: IASEP_NOTICE_INTENT, replyMessage: IASEP_NOTICE_REPLY };
  },
};

// Saudação inicial SEM IA: roda depois das máquinas de estado, então quem está no
// meio de um fluxo nunca é interceptado. Contato novo (nenhuma resposta da clínica
// nas últimas 6 h) recebe o menu; paciente só numa saudação pura.
const greetingStage: Stage = {
  guard: "[Twilio Initial Greeting Error]:",
  async run(ctx) {
    const { phone, conversationId, input } = ctx;
    if ((ctx.conversationKind !== "patient" || isPureGreeting(input.body)) && !(await hasRecentOutbound(conversationId))) {
      const { sendMainMenu } = await import("./welcome-menu");
      const menu = await sendMainMenu({ phone, conversationId });
      return { intent: MENU_INTENT, replyMessage: menu.replyMessage };
    }
    // Botões "lista de espera", "mapeamento" e "menor de 4 anos" do site, quando
    // o menu não cabe: o texto pronto já diz o que a pessoa quer.
    const prefill = detectSitePrefill(input.body);
    if (prefill && prefill !== "info") return { intent: sitePrefillIntent(prefill), replyMessage: SITE_PREFILL_REPLIES[prefill] };
  },
};

// Agente conversacional de FAQ (lib/twilio-faq-bot.ts): responde dúvidas recorrentes
// com base em `clinic_faq` e no histórico, e escala para a recepção quando necessário.
const faqStage: Stage = {
  guard: "[Twilio FAQ Bot Error]:",
  async run(ctx) {
    const { processFaqBotStep } = await import("./twilio-faq-bot");
    const result = await processFaqBotStep({
      phone: ctx.phone,
      body: ctx.input.body,
      conversationId: ctx.conversationId,
      patientId: ctx.patientId,
      guardianId: ctx.guardianId,
      conversationKind: ctx.conversationKind,
    });
    if (result.handled) return { intent: result.intent, replyMessage: result.replyMessage, concluded: result.concluded };
  },
};

// Resposta padrão amigável (Gemini indisponível, sem chave ou teto diário atingido),
// editável em chatbot_settings.greeting_fallback.
const greetingFallbackStage: Stage = {
  guard: "[Twilio Greeting Fallback Settings Error]:",
  async run() {
    const { getChatbotSettings } = await import("./twilio-faq-bot");
    const settings = await getChatbotSettings(DEV_CLINIC_ID);
    if (settings.greetingFallback) return { intent: "atendimento_geral", replyMessage: settings.greetingFallback };
  },
};

// Quem já conversou com a clínica nas últimas horas não recebe as boas-vindas de novo.
const recentOutboundStage: Stage = {
  guard: "[Twilio Fallback Recent Outbound Error]:",
  async run(ctx) {
    if (await hasRecentOutbound(ctx.conversationId)) return { intent: "atendimento_geral", replyMessage: FALLBACK_SHORT_REPLY };
  },
};

// A ordem é o contrato. Estágios com humano na conversa/chave-geral desligada
// respondem em silêncio; falha antes deste ponto é fail-closed (ver CENTRAL_STAGES).
const CENTRAL_STAGES: Stage[] = [
  menuResetStage,
  sessionSnapshotStage,
  intakeStage,
  evaluationOfferStage,
  npsReplyStage,
  coldMediaStage,
  handoffResumeStage,
  humanHandlingStage,
  botEnabledStage,
  audioStage,
  // IASEP vem antes do menu (21/12/2026): quem tem a conversa ligada ao IASEP e escolhe
  // uma opção do menu também precisa receber o aviso e a lista de espera, em vez de cair
  // em "outros assuntos" e parar em Novos contatos. Fica depois do gate humano e da
  // chave-geral, então não fala por cima da equipe.
  iasepWaitlistStage,
  iasepNoticeStage,
  welcomeMenuStage,
];

const BOT_STAGES: Stage[] = [
  // O IASEP (aviso e lista de espera) roda na Central, antes do menu e destes bots de fluxo.
  absenceStage,
  preAnamnesisStage,
  anamnesisStage,
  humanRequestStage,
  greetingStage,
  faqStage,
  greetingFallbackStage,
  recentOutboundStage,
];

async function runStages(stages: Stage[], ctx: RouterCtx): Promise<IncomingReply | undefined> {
  for (const stage of stages) {
    if (!stage.guard) {
      const reply = await stage.run(ctx);
      if (reply) return reply;
      continue;
    }
    try {
      const reply = await stage.run(ctx);
      if (reply) return reply;
    } catch (err) {
      console.error(stage.guard, err);
    }
  }
}

async function runCentral(input: IncomingMessageParams, phone: string): Promise<{ ctx: RouterCtx } | { reply: IncomingReply }> {
  const opened = await openConversation(input, phone);
  if (!("input" in opened)) return { reply: opened };
  const reply = await runStages(CENTRAL_STAGES, opened);
  return reply ? { reply } : { ctx: opened };
}

export async function handleTwilioIncomingMessage(params: IncomingMessageParams): Promise<IncomingReply> {
  const phone = formatE164Phone(params.from.replace("whatsapp:", ""));
  if (isStopMessage(params.body)) await registerOptOut(phone);

  let central: Awaited<ReturnType<typeof runCentral>>;
  try {
    central = await runCentral(params, phone);
  } catch (err) {
    console.error("[Twilio Central Multicanal Error]:", err);
    // Fail-closed: sem a Central não dá para checar o gate humano (`is_bot_active`)
    // nem a chave-geral do bot; responder arriscaria falar por cima de um humano.
    return { replyMessage: "", intent: "pipeline_error" };
  }
  if ("reply" in central) return central.reply;

  const reply = await runStages(BOT_STAGES, central.ctx);
  if (reply) return reply;

  return {
    intent: "atendimento_geral",
    replyMessage:
      `Olá! 💙 Boas-vindas ao *${CLINIC_NAME}*! 🧩\n\n` +
      "• Para ver as opções, responda *MENU*.\n\n" +
      "Ou escreva sua dúvida por aqui! ✨",
  };
}
