// lib/twilio-intake-bot.ts
// Máquina de estados do bot de WhatsApp do "acolhimento oriundo de plano de
// saúde": depois que o supervisor aprova um lead extraído do PDF do
// convênio (app/supervisao/acolhimento-actions.ts), este bot conversa com o
// responsável pra coletar Laudo + Guia/Autorização, espera a validação do
// supervisor e, uma vez aprovada, oferece os horários vagos da avaliação —
// o responsável escolhe pelo número, e o agendamento é feito de forma
// atômica via a RPC `book_intake_lead_slot_atomic`. Mesmo desenho de
// lib/twilio-anamnesis-bot.ts (chatbot_sessions por telefone), mas com
// `flow`/`lead_id` (migration 20260907170006) pra não colidir com os outros
// bots que também usam chatbot_sessions.
import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET } from "@/lib/file-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildMessagePreview, formatE164Phone, findOrCreateConversation } from "@/lib/twilio";
import { sendWhatsApp } from "@/lib/whatsapp";
import { DUPLICATE_MEDIA_REPLY, isDuplicateContent } from "@/lib/whatsapp-media-pure";
import { downloadTwilioMedia, ALLOWED_MIME_TYPES, extensionFor, MAX_FILE_BYTES } from "@/lib/registration-drafts-ingest";
import { sanitizeFileName } from "@/lib/file-name";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { runLaudoExtraction } from "@/lib/laudo-extraction";
import { BOOKED_APPOINTMENT_STATUSES } from "@/lib/status-sets";

const MIN_FILES_TO_AUTO_ADVANCE = 3;

type IntakeStep = "intake_awaiting_documents" | "intake_awaiting_card_number" | "intake_pending_supervisor" | "intake_awaiting_slot" | "intake_completed";

// `aba_class_id` presente = a opção oferecida é um bloco de 2h de Treino
// ABA numa turma (sala e horário vêm da turma), não uma sessão de avaliação
// de 50min. A reserva então passa por `book_aba_training_slot_atomic` em vez
// de `book_intake_lead_slot_atomic` — ver
// supabase/migrations/20260910040000_aba_training_billing_and_intake.sql.
type OfferedSlot = {
  index: number;
  label: string;
  starts_at: string;
  ends_at: string;
  therapist_id: string;
  room_id: string;
  aba_class_id?: string | null;
};

type AdminClient = ReturnType<typeof createAdminClient>;

async function getLeadFileHashes(admin: AdminClient, leadId: string): Promise<string[]> {
  const { data } = await admin.from("insurance_intake_lead_files").select("content_sha256").eq("lead_id", leadId);
  return (data ?? []).map((r) => r.content_sha256).filter((h): h is string => Boolean(h));
}

async function getLeadFileCount(admin: AdminClient, leadId: string): Promise<number> {
  const { count } = await admin.from("insurance_intake_lead_files").select("id", { count: "exact", head: true }).eq("lead_id", leadId);
  return count ?? 0;
}

/**
 * Anexa ao lead arquivos que chegam depois de os documentos já terem sido
 * entregues (lead em análise ou esperando o número do cartão) e dispara a
 * leitura por IA de cada um.
 */
async function attachExtraFiles(admin: AdminClient, leadId: string, media: { url: string; contentType?: string }[]): Promise<void> {
  const knownHashes = await getLeadFileHashes(admin, leadId);
  for (const item of media) {
    const downloaded = await downloadTwilioMedia(item.url, item.contentType);
    if (!downloaded || !ALLOWED_MIME_TYPES.has(downloaded.mime) || downloaded.buffer.byteLength > MAX_FILE_BYTES) continue;
    if (isDuplicateContent(knownHashes, downloaded.sha256)) continue;
    const existingCount = await getLeadFileCount(admin, leadId);
    const fileName = `${existingCount}-${Date.now()}.${extensionFor(downloaded.mime)}`;
    const storagePath = `intake/leads/${leadId}/${fileName}`;
    const { error: uploadError } = await admin.storage.from(DOCUMENTS_BUCKET).upload(storagePath, downloaded.buffer, { contentType: downloaded.mime, upsert: false });
    if (!uploadError) {
      const { data: insertedFile } = await admin
        .from("insurance_intake_lead_files")
        .insert({
          lead_id: leadId,
          storage_path: storagePath,
          mime_type: downloaded.mime,
          size_bytes: downloaded.buffer.byteLength,
          original_name: sanitizeFileName(fileName),
          twilio_media_url: item.url,
          content_sha256: downloaded.sha256,
        })
        .select("id")
        .single();
      if (insertedFile) {
        knownHashes.push(downloaded.sha256);
        void runLaudoExtraction(insertedFile.id);
      }
      await admin.from("insurance_intake_leads").update({ last_file_at: new Date().toISOString() }).eq("id", leadId);
    }
  }
}

/**
 * Loga uma mensagem do bot em `messages`/`twilio_conversations` — mesmo
 * padrão do webhook (app/api/webhooks/twilio/route.ts), mas chamado tanto
 * pelas respostas em tempo real deste bot (log feito pelo próprio webhook,
 * então NÃO é usado por processIntakeBotStep) quanto pelos envios
 * "fora de banda" disparados pelas Server Actions do supervisor (aprovar
 * contato, aprovar/rejeitar documentos) — esses precisam logar por conta
 * própria porque não passam pelo webhook de entrada.
 */
async function sendIntakeMessage(
  admin: AdminClient,
  params: { patientId: string; guardianId?: string | null; conversationId?: string | null; phoneE164: string; text: string },
): Promise<{ success: boolean; error?: string }> {
  // Só a 1ª mensagem (startIntakeConversation) precisa do template Meta —
  // a partir da primeira resposta do responsável, a janela de 24h de
  // serviço está aberta e mensagem livre é entregue normalmente.
  const send = await sendWhatsApp({ to: params.phoneE164, message: params.text });

  let conversationId = params.conversationId ?? null;
  if (!conversationId) {
    try {
      const conversation = await findOrCreateConversation({
        phoneNumber: params.phoneE164,
        patientId: params.patientId,
        guardianId: params.guardianId ?? undefined,
      });
      conversationId = conversation.id;
    } catch (err) {
      console.error("[Intake Bot] Falha ao localizar conversa:", err);
    }
  }

  if (conversationId) {
    await admin.from("messages").insert({
      patient_id: params.patientId,
      guardian_id: params.guardianId ?? null,
      conversation_id: conversationId,
      sender_type: "bot",
      channel: "whatsapp",
      direction: "outbound",
      body: params.text,
      sent_at: new Date().toISOString(),
      twilio_sid: send.messageId ?? null,
      delivery_status: send.success ? "sent" : "failed",
    });
    await admin
      .from("twilio_conversations")
      .update({ last_message_at: new Date().toISOString(), last_message_preview: buildMessagePreview(params.text) })
      .eq("id", conversationId);
  }

  return send.success ? { success: true } : { success: false, error: send.error };
}

/**
 * Inicia a conversa do bot com o responsável de um lead recém-aprovado.
 * Chamado por approveIntakeLeadsAndStartContact
 * (app/supervisao/acolhimento-actions.ts) depois de criar
 * paciente/responsável/conversa. Recusa iniciar se o telefone já estiver
 * numa sessão de bot ATIVA de outro fluxo (evita que duas conversas
 * concorrentes escrevam na mesma linha de chatbot_sessions) — nesse caso
 * quem chamou decide o que fazer (o lead fica 'failed' com o motivo).
 */
export async function startIntakeConversation(leadId: string): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient();

  const { data: lead } = await admin
    .from("insurance_intake_leads")
    .select("id, patient_id, guardian_id, conversation_id, phone_e164, patient_full_name, insurer_id, insurers(name)")
    .eq("id", leadId)
    .maybeSingle();

  if (!lead || !lead.patient_id || !lead.phone_e164) {
    return { success: false, error: "Lead sem paciente ou telefone válido." };
  }

  const { data: existingSession } = await admin.from("chatbot_sessions").select("current_step, flow").eq("phone_number", lead.phone_e164).maybeSingle();

  const stepIsFree = !existingSession || existingSession.current_step === "idle" || existingSession.current_step === "completed" || (existingSession.flow === "intake" && (existingSession.current_step ?? "").startsWith("intake_"));
  if (!stepIsFree) {
    return { success: false, error: "Este telefone já está em outro atendimento automático — tente novamente mais tarde." };
  }

  const insurerRef = Array.isArray(lead.insurers) ? lead.insurers[0] : lead.insurers;
  const insurerName = insurerRef?.name ?? "seu plano de saúde";
  const childName = lead.patient_full_name ?? "seu(sua) filho(a)";

  const text =
    `Olá! 💙 Boas-vindas ao *FaçaAmigos*!\n\n` +
    `Recebemos do *${insurerName}* o encaminhamento de *${childName}*. 🧩\n\n` +
    `Para agendar, envie foto ou PDF dos documentos:\n` +
    `1️⃣ *Laudo Médico*\n` +
    `2️⃣ *Carteirinha do Plano* (frente e verso, ou PDF)\n` +
    `3️⃣ *Guia / Autorização do Plano* — se já tiver (não é obrigatória; sem ela, a autorização é feita aqui na clínica)\n\n` +
    `Ao terminar, responda *PRONTO*. (Ou *PARAR* para encerrar).`;

  const templateSid = process.env.TWILIO_INTAKE_TEMPLATE_CONTENT_SID;
  const send = await sendWhatsApp({
    to: lead.phone_e164,
    message: text,
    ...(templateSid ? { contentSid: templateSid, contentVariables: { "1": insurerName, "2": childName } } : {}),
  });

  if (!send.success) {
    return { success: false, error: send.error ?? "Falha ao enviar mensagem via WhatsApp." };
  }

  let conversationId = lead.conversation_id;
  if (!conversationId) {
    try {
      const conversation = await findOrCreateConversation({ phoneNumber: lead.phone_e164, patientId: lead.patient_id, guardianId: lead.guardian_id ?? undefined });
      conversationId = conversation.id;
      await admin.from("insurance_intake_leads").update({ conversation_id: conversationId }).eq("id", leadId);
    } catch (err) {
      console.error("[Intake Bot] Falha ao criar conversa:", err);
    }
  }

  if (conversationId) {
    await admin.from("messages").insert({
      patient_id: lead.patient_id,
      guardian_id: lead.guardian_id ?? null,
      conversation_id: conversationId,
      sender_type: "bot",
      channel: "whatsapp",
      direction: "outbound",
      body: text,
      sent_at: new Date().toISOString(),
      twilio_sid: send.messageId ?? null,
      delivery_status: "sent",
    });
    // last_message_at/last_message_sender vêm do trigger trg_conversation_last_sender.
    await admin
      .from("twilio_conversations")
      .update({ last_message_preview: buildMessagePreview(text) })
      .eq("id", conversationId);
  }

  await admin.from("chatbot_sessions").upsert(
    {
      phone_number: lead.phone_e164,
      flow: "intake",
      lead_id: leadId,
      current_step: "intake_awaiting_documents",
      collected_data: { child_name: childName, insurer_name: insurerName },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number" },
  );

  return { success: true };
}

/**
 * Envia (fora do fluxo de resposta a mensagem inbound) uma atualização de
 * status para o responsável de um lead — aprovação/rejeição de documentos,
 * lista de horários. Usado pelas Server Actions do supervisor.
 */
export async function pushIntakeUpdate(leadId: string, text: string): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: lead } = await admin
    .from("insurance_intake_leads")
    .select("patient_id, guardian_id, conversation_id, phone_e164")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead || !lead.patient_id || !lead.phone_e164) return { success: false, error: "Lead sem paciente ou telefone." };

  return sendIntakeMessage(admin, {
    patientId: lead.patient_id,
    guardianId: lead.guardian_id,
    conversationId: lead.conversation_id,
    phoneE164: lead.phone_e164,
    text,
  });
}

/** Grava os horários oferecidos na sessão do bot e avança pro step de escolha. */
export async function setIntakeAwaitingSlot(leadId: string, phoneE164: string, slots: OfferedSlot[]): Promise<void> {
  const admin = createAdminClient();
  const { data: session } = await admin.from("chatbot_sessions").select("collected_data").eq("phone_number", phoneE164).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const collected = (session?.collected_data as Record<string, any>) ?? {};
  collected.available_slots = slots;

  await admin.from("chatbot_sessions").upsert(
    { phone_number: phoneE164, flow: "intake", lead_id: leadId, current_step: "intake_awaiting_slot", collected_data: collected, updated_at: new Date().toISOString() },
    { onConflict: "phone_number" },
  );
}

export type IntakeBotResult = { handled: boolean; replyMessage: string };

/** Fecha a coleta de documentos: sessão e lead passam a aguardar o supervisor. */
async function advanceToSupervisor(admin: AdminClient, phone: string, leadId: string): Promise<IntakeBotResult> {
  await admin.from("chatbot_sessions").update({ current_step: "intake_pending_supervisor", updated_at: new Date().toISOString() }).eq("phone_number", phone);
  await admin.from("insurance_intake_leads").update({ status: "pending_supervisor" }).eq("id", leadId);
  return {
    handled: true,
    replyMessage: "Tudo certo! 🎉 Recebemos os documentos. Nossa equipe vai conferir e avisamos por aqui assim que estiver aprovado, com os horários disponíveis para a avaliação.",
  };
}

/**
 * Processa uma mensagem inbound do WhatsApp contra a máquina de estados do
 * bot de acolhimento. Só "pega" a mensagem se a sessão do telefone já
 * estiver num step `intake_*` — chamado ANTES da ingestão genérica de
 * "cadastro assistido por IA" em lib/twilio.ts (passo 0.6).
 */
export async function processIntakeBotStep(params: { from: string; body: string; media?: { url: string; contentType?: string }[] }): Promise<IntakeBotResult> {
  const phone = formatE164Phone(params.from.replace("whatsapp:", ""));
  const rawBody = (params.body || "").trim();
  const upperBody = rawBody.toUpperCase();
  const media = params.media ?? [];

  const admin = createAdminClient();
  const { data: session } = await admin.from("chatbot_sessions").select("*").eq("phone_number", phone).maybeSingle();

  if (!session || session.flow !== "intake" || !(session.current_step ?? "").startsWith("intake_")) {
    return { handled: false, replyMessage: "" };
  }

  const leadId: string | null = session.lead_id;
  const step = session.current_step as IntakeStep;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (session.collected_data as Record<string, any>) ?? {};
  const patientId: string | null = data.patient_id ?? null;

  if (!leadId && !patientId) {
    return { handled: false, replyMessage: "" };
  }

  if (step !== "intake_awaiting_slot") {
    if (!leadId) return { handled: false, replyMessage: "" };
  }

  if (upperBody === "PARAR" || upperBody === "SAIR") {
    await admin.from("chatbot_sessions").update({ current_step: "idle", updated_at: new Date().toISOString() }).eq("phone_number", phone);
    if (leadId) {
      await admin.from("insurance_intake_leads").update({ status: "cancelled", status_reason: "opt_out", cancelled_at: new Date().toISOString() }).eq("id", leadId);
    }
    return { handled: true, replyMessage: "Tudo bem, encerramos por aqui. Se precisar, é só chamar a clínica diretamente. 🙏" };
  }

  if (upperBody === "AJUDA") {
    return {
      handled: true,
      replyMessage: "Você pode mandar foto ou PDF do Laudo e da Carteirinha do plano (frente e verso, ou PDF) por aqui — e da Guia/autorização, se já tiver (não é obrigatória). Quando terminar, responda *PRONTO*. Para encerrar, responda *PARAR*.",
    };
  }

  // A partir daqui, para etapas de documentos e dados, leadId é obrigatório
  if (step !== "intake_awaiting_slot" && !leadId) {
    return { handled: false, replyMessage: "" };
  }
  const leadIdStr = leadId!;

  // --- intake_awaiting_documents ------------------------------------------
  if (step === "intake_awaiting_documents") {
    let savedCount = 0;
    let sawUnsupported = false;
    let sawDownloadFailure = false;
    let sawDuplicate = false;
    const knownHashes = await getLeadFileHashes(admin, leadIdStr);

    for (const item of media) {
      const downloaded = await downloadTwilioMedia(item.url, item.contentType);
      if (!downloaded) {
        sawDownloadFailure = true;
        continue;
      }
      if (!ALLOWED_MIME_TYPES.has(downloaded.mime) || downloaded.buffer.byteLength > MAX_FILE_BYTES) {
        sawUnsupported = true;
        continue;
      }
      // Reenvio do mesmo arquivo (a MediaUrl muda a cada envio): ignora.
      if (isDuplicateContent(knownHashes, downloaded.sha256)) {
        sawDuplicate = true;
        continue;
      }

      const existingCount = await getLeadFileCount(admin, leadIdStr);
      const fileName = `${existingCount + savedCount}-${Date.now()}.${extensionFor(downloaded.mime)}`;
      const storagePath = `intake/leads/${leadIdStr}/${fileName}`;

      const { error: uploadError } = await admin.storage.from(DOCUMENTS_BUCKET).upload(storagePath, downloaded.buffer, {
        contentType: downloaded.mime,
        upsert: false,
      });
      if (uploadError) {
        sawDownloadFailure = true;
        continue;
      }

      const { data: insertedFile, error: insertError } = await admin
        .from("insurance_intake_lead_files")
        .insert({
          lead_id: leadIdStr,
          storage_path: storagePath,
          mime_type: downloaded.mime,
          size_bytes: downloaded.buffer.byteLength,
          original_name: sanitizeFileName(fileName),
          twilio_media_url: item.url,
          content_sha256: downloaded.sha256,
        })
        .select("id")
        .single();
      // Índice único em twilio_media_url: reentrega do webhook não duplica
      // o arquivo — erro de violação de unicidade é esperado e ignorado.
      if (!insertError) {
        savedCount++;
        knownHashes.push(downloaded.sha256);
        // Fire-and-forget: o agente de IA já lê o laudo/guia assim que
        // chega, pra a validação do supervisor (app/supervisao) já vir com
        // o resumo pronto — não faz o responsável esperar no WhatsApp pela
        // chamada ao Gemini (pode levar dezenas de segundos).
        if (insertedFile) void runLaudoExtraction(insertedFile.id);
      }
    }

    if (savedCount > 0) {
      await admin.from("insurance_intake_leads").update({ last_file_at: new Date().toISOString() }).eq("id", leadIdStr);
    }

    const totalFiles = await getLeadFileCount(admin, leadIdStr);
    const readyToAdvance = upperBody === "PRONTO" || totalFiles >= MIN_FILES_TO_AUTO_ADVANCE;

    if (readyToAdvance && totalFiles > 0) {
      // Todo convênio precisa do número do cartão além da imagem da
      // carteirinha. O lead pode já trazê-lo do PDF do convênio — só pergunta
      // se faltar.
      const { data: lead } = await admin.from("insurance_intake_leads").select("card_number").eq("id", leadIdStr).maybeSingle();
      if (!lead?.card_number?.trim()) {
        await admin.from("chatbot_sessions").update({ current_step: "intake_awaiting_card_number", updated_at: new Date().toISOString() }).eq("phone_number", phone);
        return {
          handled: true,
          replyMessage: "Documentos recebidos! 🎉 Falta só um detalhe: digite o *número do cartão* (número da carteirinha) do plano:",
        };
      }
      return advanceToSupervisor(admin, phone, leadIdStr);
    }

    if (upperBody === "PRONTO" && totalFiles === 0) {
      return { handled: true, replyMessage: "Ainda não recebemos nenhum arquivo. Pode mandar o Laudo e a foto da Carteirinha do plano (frente e verso, ou PDF) por aqui? A Guia/autorização é opcional." };
    }

    if (savedCount > 0) {
      return {
        handled: true,
        replyMessage: `Recebido! Já são *${totalFiles} arquivo(s)*. Pode mandar os outros ou, se já enviou tudo, responda *PRONTO*.`,
      };
    }

    if (sawDuplicate && !sawUnsupported && !sawDownloadFailure) {
      return { handled: true, replyMessage: DUPLICATE_MEDIA_REPLY };
    }
    if (sawUnsupported) {
      return { handled: true, replyMessage: "Só conseguimos ler fotos (JPG/PNG) e PDF, até 25MB. Pode reenviar nesse formato?" };
    }
    if (sawDownloadFailure) {
      return { handled: true, replyMessage: "Não conseguimos salvar o arquivo agora. Pode tentar enviar de novo em alguns instantes?" };
    }

    return {
      handled: true,
      replyMessage: "Aguardando os documentos: *Laudo* e *Carteirinha* do plano (frente e verso, ou PDF) — a *Guia/autorização* é opcional. Pode mandar foto ou PDF por aqui, ou responda *AJUDA*.",
    };
  }

  // --- intake_awaiting_card_number -----------------------------------------
  if (step === "intake_awaiting_card_number") {
    // Arquivo que chega aqui ainda é anexado ao lead.
    await attachExtraFiles(admin, leadIdStr, media);

    // Aceita "0 123 456789 00-1", mas exige um mínimo de caracteres
    // alfanuméricos (carteirinhas variam de 8 a 20 dígitos/letras).
    const cardNumber = rawBody.replace(/[^A-Za-z0-9]/g, "");
    if (cardNumber.length < 6) {
      return { handled: true, replyMessage: "Não consegui identificar o número. Digite o *número do cartão* (número da carteirinha) do plano, exatamente como está impresso:" };
    }

    await admin.from("insurance_intake_leads").update({ card_number: cardNumber }).eq("id", leadIdStr);
    return advanceToSupervisor(admin, phone, leadIdStr);
  }

  // --- intake_pending_supervisor -------------------------------------------
  if (step === "intake_pending_supervisor") {
    // Documentos extras ainda são aceitos e anexados ao lead, mesmo já em análise.
    await attachExtraFiles(admin, leadIdStr, media);

    return {
      handled: true,
      replyMessage: "Seus documentos já estão com a nossa equipe para conferência. Assim que forem aprovados, mandamos os horários disponíveis por aqui!",
    };
  }

  // --- intake_awaiting_slot -------------------------------------------------
  if (step === "intake_awaiting_slot") {
    const slots = (data.available_slots as OfferedSlot[] | undefined) ?? [];
    const choiceNum = parseInt(rawBody, 10);
    const selected = slots.find((s) => s.index === choiceNum);

    if (!choiceNum || !selected) {
      return { handled: true, replyMessage: "Opção inválida. Responda apenas com o *número* do horário desejado (ex.: 1, 2, 3...)." };
    }

    if (leadId) {
      const { data: rpcResult, error: rpcErr } = selected.aba_class_id
        ? await admin.rpc("book_aba_training_slot_atomic", {
            p_lead_id: leadId,
            p_class_id: selected.aba_class_id,
            p_therapist_id: selected.therapist_id,
            p_starts_at: selected.starts_at,
          })
        : await admin.rpc("book_intake_lead_slot_atomic", {
            p_lead_id: leadId,
            p_therapist_id: selected.therapist_id,
            p_room_id: selected.room_id,
            p_starts_at: selected.starts_at,
            p_ends_at: selected.ends_at,
          });

      const resObj = rpcResult as { success?: boolean; error?: string } | null;
      if (rpcErr || !resObj?.success) {
        const reason = resObj?.error || rpcErr?.message || "Erro ao efetuar a reserva.";
        return { handled: true, replyMessage: `⚠️ ${reason}\n\nResponda com outro número de horário vago.` };
      }
    } else if (patientId) {
      // Conflito de agenda de terapeuta ou sala
      const { data: conflict } = await admin
        .from("appointments")
        .select("id")
        .or(`therapist_id.eq.${selected.therapist_id},room_id.eq.${selected.room_id}`)
        .in("status", BOOKED_APPOINTMENT_STATUSES)
        .lt("starts_at", selected.ends_at)
        .gt("ends_at", selected.starts_at)
        .limit(1);

      if (conflict && conflict.length > 0) {
        return { handled: true, replyMessage: "⚠️ Esse horário acabou de ser ocupado. Por favor, escolha outra opção digitando o número correspondente." };
      }

      const { error: insertErr } = await admin.from("appointments").insert({
        patient_id: patientId,
        therapist_id: selected.therapist_id,
        room_id: selected.room_id,
        starts_at: selected.starts_at,
        ends_at: selected.ends_at,
        status: "agendada",
        is_evaluation: true,
        is_provisional: true,
        modality: "individual",
        discipline: "Avaliação Multifuncional",
      });

      if (insertErr) {
        return { handled: true, replyMessage: "⚠️ Erro ao registrar a reserva. Responda com outro número de horário vago." };
      }
    }

    await admin.from("chatbot_sessions").update({ current_step: "idle", collected_data: {}, updated_at: new Date().toISOString() }).eq("phone_number", phone);

    const formattedDate = new Date(selected.starts_at).toLocaleString("pt-BR", {
      timeZone: CLINIC_TIMEZONE,
      dateStyle: "full",
      timeStyle: "short",
    });

    return {
      handled: true,
      replyMessage:
        `⏳ *Horário em aprovação!*\n\n` +
        `👤 *Paciente:* ${data.child_name ?? "—"}\n` +
        `📅 *Data e horário escolhido:* ${formattedDate}` +
        (selected.aba_class_id ? `\n⏱️ *Duração:* bloco de 2h (3 sessões de 40min)` : "") +
        `\n\n` +
        "Nossa supervisão irá analisar os documentos e a data escolhida. Em breve você receberá a confirmação final por aqui, junto com o convite para responder algumas perguntas antes da consulta!",
    };
  }

  return { handled: false, replyMessage: "" };
}
