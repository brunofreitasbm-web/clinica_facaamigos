// Fluxo automático "plano autorizou → 3 horários → supervisão confirma" da 1ª
// avaliação, via WhatsApp (Twilio):
//
//   1. startEvaluationOffer: ao clicar "Plano autorizou", manda um TEMPLATE
//      (fora da janela de 24h) com os botões "Quero agendar" / "Agora não".
//   2. processEvaluationOfferStep: trata as respostas do responsável. "Quero
//      agendar" → menu com 3 horários (preenchimento de turno); escolha →
//      reserva atômica (RPC book_evaluation_offer_slot_atomic) → card
//      provisório na Agenda 1ª Avaliação; "Nenhum serve" → próximos 3.
//   3. A Supervisão confirma/recusa em app/supervisao (RPCs
//      confirm_evaluation_offer / reject_evaluation_offer).
//   4. tickEvaluationOffers (cron): lembrete com 24h, expira com 48h.
//
// Estado vive em `evaluation_offers` (migration 20261029130000) e na sessão
// do telefone em `chatbot_sessions` (flow = 'eval_offer', lead_id sempre
// null — um lead_id velho de outro fluxo desviaria a resposta pro bot errado).
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { CLINIC_NAME } from "@/lib/clinic-identity";
import { civilDateInTimeZone, todayInTimeZone } from "@/lib/timezone";
import { canResuggest, DEVOLUTIVA_OFFER_PAGE_SIZE, devolutivaMinOfferDate } from "@/lib/evaluation-offer-slots-pure";
import { findOrCreateConversation, formatE164Phone, getTwilioContentSidForCategory } from "@/lib/twilio";
import { resetChatbotSession } from "@/lib/chatbot-session";
import { recordBotMessage } from "@/lib/bot-outbound-log";
import { captureResumeSnapshot } from "@/lib/handoff-resume-capture";
import { sendWhatsApp } from "@/lib/whatsapp";
import { computeEvaluationOfferSlots, type EvaluationOfferSlot } from "@/lib/evaluation-offer-slots";
import { isEvaluationAlreadyDone, isPhoneFreeForOffer, isOfferStalled } from "@/lib/evaluation-offer-session-pure";
import { parseInterestReply, parseSlotReply } from "@/lib/evaluation-offer-reply-pure";
import { OPEN_OFFER_STATUSES, OFFER_AWAITING_FAMILY_STATUSES } from "@/lib/status-sets";

export const EVAL_OFFER_FLOW = "eval_offer";
const STEP_INTEREST = "eval_offer_awaiting_interest";
const STEP_CHOICE = "eval_offer_awaiting_choice";

/** Assinatura que fecha todas as mensagens (e os templates) deste fluxo. */
export const BRAND_LINE = CLINIC_NAME;

// 23h, não 24h: o lembrete precisa sair DENTRO da janela de 24h do WhatsApp (contada
// desde a última mensagem do responsável); o cron roda a cada 30min, então ainda
// sobra margem antes de a janela fechar.
const REMINDER_AFTER_MS = 23 * 60 * 60 * 1000;
const EXPIRE_AFTER_MS = 48 * 60 * 60 * 1000;
const MAX_INVALID_REPLIES = 2;

// `evaluation_offers` ainda não está em lib/database.types.ts (migration
// 20261029130000 precisa ser aplicada e os tipos regenerados).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = SupabaseClient<any>;
const loose = () => createAdminClient() as unknown as Loose;

export type OfferKind = "avaliacao" | "devolutiva";

type OfferRow = {
  id: string;
  clinic_id: string;
  patient_id: string;
  phone_e164: string;
  status: string;
  offer_kind?: OfferKind | null;
  min_offer_date?: string | null;
  offered_slots: EvaluationOfferSlot[] | null;
  page: number;
  offer_anchor_date: string | null;
  invalid_attempts: number;
  sent_at: string | null;
  reminder_sent_at: string | null;
};

function isDevolutivaOffer(row: Pick<OfferRow, "offer_kind">): boolean {
  return row.offer_kind === "devolutiva";
}

function slotOptionsForRow(row: Pick<OfferRow, "offer_kind" | "min_offer_date">) {
  if (!isDevolutivaOffer(row)) return {};
  return {
    minDate: row.min_offer_date ?? devolutivaMinOfferDate(todayInTimeZone(CLINIC_TIMEZONE)),
    pageSize: DEVOLUTIVA_OFFER_PAGE_SIZE,
    preferDistinctDays: true,
  };
}

/** Âncora da janela: data (fuso da clínica) do 1º horário da lista. */
function anchorOf(slots: EvaluationOfferSlot[]): string | null {
  return slots[0] ? civilDateInTimeZone(new Date(slots[0].starts_at), CLINIC_TIMEZONE) : null;
}

export type StartOfferResult =
  | { status: "sent"; offerId: string }
  | { status: "duplicate"; offerId: string }
  | { status: "no_phone" | "no_slots" | "busy" | "failed" | "already_evaluated"; offerId?: string; error: string };

// ---------------------------------------------------------------------------
// Envio + log
// ---------------------------------------------------------------------------

async function sendAndLog(params: {
  patientId: string;
  phoneE164: string;
  text: string;
  contentSid?: string;
  contentVariables?: Record<string, string>;
}): Promise<{ success: boolean; messageId?: string; error?: string; errorCode?: number }> {
  const admin = createAdminClient();
  const send = await sendWhatsApp({
    to: params.phoneE164,
    message: params.text,
    ...(params.contentSid ? { contentSid: params.contentSid, contentVariables: params.contentVariables } : {}),
  });

  try {
    const conversation = await findOrCreateConversation({ phoneNumber: params.phoneE164, patientId: params.patientId });
    await recordBotMessage(admin, {
      conversationId: conversation.id,
      body: params.text,
      messageId: send.messageId,
      deliveryStatus: send.success ? "sent" : "failed",
      columns: { patient_id: params.patientId },
    });
  } catch (err) {
    console.error("[Evaluation Offer] Falha ao registrar mensagem:", err);
  }

  return { success: send.success, messageId: send.messageId, error: send.error, errorCode: send.errorCode };
}

function firstName(full: string | null | undefined, fallback: string): string {
  return (full ?? "").trim().split(/\s+/)[0] || fallback;
}

/** Tempo desde o último contato: o mais recente entre o envio da oferta e a última mensagem do responsável. */
async function msSinceLastContact(admin: Loose, row: OfferRow, nowMs: number): Promise<number> {
  const { data } = await admin
    .from("twilio_conversations")
    .select("last_inbound_at")
    .eq("phone_number", row.phone_e164)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastInbound = data?.last_inbound_at ? Date.parse(data.last_inbound_at as string) : 0;
  return nowMs - Math.max(Date.parse(row.sent_at as string), lastInbound);
}

/** Primeiro nome do responsável (financeiro primeiro) e nome da criança, para as variáveis dos templates. */
async function getOfferNames(admin: Loose, patientId: string): Promise<{ guardianName: string; childName: string }> {
  const [{ data: patient }, { data: guardians }] = await Promise.all([
    admin.from("patients").select("full_name").eq("id", patientId).maybeSingle(),
    admin.from("guardians").select("full_name, is_financial").eq("patient_id", patientId),
  ]);
  const list = (guardians ?? []) as { full_name: string | null; is_financial: boolean | null }[];
  const guardian = list.find((g) => g.is_financial && g.full_name) ?? list.find((g) => g.full_name);
  return {
    guardianName: firstName(guardian?.full_name, "responsável"),
    childName: (patient as { full_name?: string } | null)?.full_name ?? "seu(sua) filho(a)",
  };
}

/** Com irmãos na oferta, explica que os horários são em sequência e a ordem das crianças. */
async function groupIntro(admin: Loose, groupIds: string[], intro: string): Promise<string> {
  if (groupIds.length < 2) return intro;
  const { data } = await admin.from("evaluation_offers").select("id, patient_id").in("id", groupIds);
  const byId = new Map(((data ?? []) as { id: string; patient_id: string }[]).map((o) => [o.id, o.patient_id]));
  const names = await Promise.all(
    groupIds.map(async (id) => firstName((await getOfferNames(admin, byId.get(id) ?? "")).childName, "criança")),
  );
  return `${intro}\n\nOs horários são *em sequência*, na ordem: ${joinNames(names)}. Cada opção mostra o horário de cada criança.`;
}

/**
 * Menu de horários. Com exatamente 3 horários e o Content SID de lista
 * configurado, vai como list-picker (variáveis: 1 = texto, 2..4 = títulos dos
 * horários; IDs fixos slot_1..3, none, human). Com 1–2 horários (ou sem o
 * template) vai como texto numerado — o parser aceita os dois jeitos.
 */
async function sendSlotList(offer: OfferRow, slots: EvaluationOfferSlot[], intro: string) {
  const listSid = process.env.TWILIO_EVAL_SLOTLIST_CONTENT_SID;
  const numbered =
    `${intro}\n\n` +
    slots.map((s) => `*${s.index}* - ${s.label}`).join("\n") +
    `\n*${slots.length + 1}* - Nenhum serve, ver outros horários` +
    `\n\nResponda apenas com o *número*.\n\n${BRAND_LINE}`;

  if (listSid && slots.length === 3 && !slots[0].companions) {
    return sendAndLog({
      patientId: offer.patient_id,
      phoneE164: offer.phone_e164,
      text: numbered,
      contentSid: listSid,
      contentVariables: { "1": intro, "2": slots[0].label, "3": slots[1].label, "4": slots[2].label },
    });
  }
  return sendAndLog({ patientId: offer.patient_id, phoneE164: offer.phone_e164, text: numbered });
}

/**
 * Irmãos do mesmo telefone entram na oferta da primeira criança (sem mensagem própria, `sent_at` nulo) e os
 * horários saem em sequência para todos. No máximo 3 crianças por oferta (a criança 1 mais 2).
 */
const MAX_GROUP_MEMBERS = 2;

async function findGroupMembers(admin: Loose, phone: string, exceptOfferId: string): Promise<{ id: string; patient_id: string }[]> {
  const { data } = await admin
    .from("evaluation_offers")
    .select("id, patient_id")
    .eq("phone_e164", phone)
    .neq("id", exceptOfferId)
    .is("sent_at", null)
    .in("status", OFFER_AWAITING_FAMILY_STATUSES)
    .order("created_at", { ascending: true })
    .limit(MAX_GROUP_MEMBERS);
  return (data ?? []) as { id: string; patient_id: string }[];
}

/** A família desistiu ou a oferta expirou: os irmãos que dependiam dela não ficam órfãos. */
async function closeGroupMembers(admin: Loose, phone: string, status: "cancelado" | "expirado", exceptOfferId: string) {
  await admin
    .from("evaluation_offers")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("phone_e164", phone)
    .neq("id", exceptOfferId)
    .is("sent_at", null)
    .in("status", OFFER_AWAITING_FAMILY_STATUSES);
}

/** "Ana", "Ana e Pedro", "Ana, Pedro e Lia" — primeiros nomes, na ordem do grupo. */
function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------------------
// 1. Disparo
// ---------------------------------------------------------------------------

export async function startEvaluationOffer(params: {
  patientId: string;
  draftId?: string | null;
  clinicId?: string;
}): Promise<StartOfferResult> {
  const admin = loose();
  const clinicId = params.clinicId ?? DEV_CLINIC_ID;

  // Idempotência: uma oferta viva por criança (índice único parcial garante no banco).
  const { data: existing } = await admin
    .from("evaluation_offers")
    .select("id")
    .eq("patient_id", params.patientId)
    .eq("offer_kind", "avaliacao")
    .in("status", OPEN_OFFER_STATUSES)
    .limit(1)
    .maybeSingle();
  if (existing) return { status: "duplicate", offerId: existing.id };

  const [{ data: patient }, { data: guardians }, draftRes, { data: insurances }, { data: evalAppts }] = await Promise.all([
    admin.from("patients").select("full_name, evaluated_at").eq("id", params.patientId).maybeSingle(),
    admin.from("guardians").select("full_name, phone, is_financial").eq("patient_id", params.patientId),
    params.draftId ? admin.from("registration_drafts").select("source_phone, authorization_waived").eq("id", params.draftId).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("patient_insurance").select("id").eq("patient_id", params.patientId).limit(1),
    admin.from("appointments").select("status").eq("patient_id", params.patientId).eq("is_evaluation", true),
  ]);

  // 1ª avaliação já feita ou marcada: nada a ofertar (e nada registrado, para não poluir a fila de falhas).
  if (isEvaluationAlreadyDone(patient as { evaluated_at: string | null } | null, ((evalAppts ?? []) as { status: string }[]).map((a) => a.status))) {
    return { status: "already_evaluated", error: "Esta criança já tem a 1ª avaliação marcada ou realizada." };
  }

  const guardianList = (guardians ?? []) as { full_name: string | null; phone: string | null; is_financial: boolean | null }[];
  const guardian = guardianList.find((g) => g.is_financial && g.phone) ?? guardianList.find((g) => g.phone);
  const phone = formatE164Phone(guardian?.phone ?? (draftRes.data as { source_phone?: string } | null)?.source_phone ?? "");
  const childName = (patient as { full_name?: string } | null)?.full_name ?? "seu(sua) filho(a)";

  const recordFailure = async (status: "falhou" | "sem_horario", error: string) => {
    const { data } = await admin
      .from("evaluation_offers")
      .insert({ clinic_id: clinicId, patient_id: params.patientId, draft_id: params.draftId ?? null, phone_e164: phone || "-", status, last_error: error })
      .select("id")
      .maybeSingle();
    return data?.id as string | undefined;
  };

  if (!phone) {
    const offerId = await recordFailure("falhou", "Responsável sem telefone cadastrado.");
    return { status: "no_phone", offerId, error: "Responsável sem telefone cadastrado." };
  }

  // Irmão: já existe convite aguardando o interesse do responsável neste telefone. Não manda outra mensagem:
  // entra na mesma oferta e os horários saem em sequência quando o responsável aceitar.
  const { data: leadOffer } = await admin
    .from("evaluation_offers")
    .select("id, expires_at")
    .eq("phone_e164", phone)
    .eq("offer_kind", "avaliacao")
    .eq("status", "aguardando_interesse")
    .not("sent_at", "is", null)
    .limit(1)
    .maybeSingle();
  if (leadOffer) {
    const { data: member } = await admin
      .from("evaluation_offers")
      .insert({
        clinic_id: clinicId,
        patient_id: params.patientId,
        draft_id: params.draftId ?? null,
        phone_e164: phone,
        status: "aguardando_interesse",
        expires_at: (leadOffer as { expires_at: string | null }).expires_at,
      })
      .select("id")
      .maybeSingle();
    if (member) return { status: "sent", offerId: member.id };
  }

  const { data: session } = await admin.from("chatbot_sessions").select("current_step, flow, updated_at, collected_data").eq("phone_number", phone).maybeSingle();
  const free = isPhoneFreeForOffer(session, EVAL_OFFER_FLOW, Date.now(), childName);
  if (!free) {
    const error = "Este telefone está em outro atendimento automático no momento.";
    const offerId = await recordFailure("falhou", error);
    return { status: "busy", offerId, error };
  }

  const probe = await computeEvaluationOfferSlots(admin, clinicId, { page: 0 });
  if (probe.length === 0) {
    const error = "Nenhum horário livre de avaliação nos próximos 21 dias.";
    const offerId = await recordFailure("sem_horario", error);
    return { status: "no_slots", offerId, error };
  }

  const now = Date.now();
  const { data: offer, error: insertError } = await admin
    .from("evaluation_offers")
    .insert({
      clinic_id: clinicId,
      patient_id: params.patientId,
      draft_id: params.draftId ?? null,
      phone_e164: phone,
      status: "aguardando_interesse",
      sent_at: new Date(now).toISOString(),
      expires_at: new Date(now + EXPIRE_AFTER_MS).toISOString(),
    })
    .select("id")
    .maybeSingle();

  if (insertError || !offer) {
    // 23505 = outra chamada simultânea criou a oferta viva primeiro.
    if (insertError?.code === "23505") {
      const { data: winner } = await admin.from("evaluation_offers").select("id").eq("patient_id", params.patientId).eq("offer_kind", "avaliacao").in("status", OPEN_OFFER_STATUSES).limit(1).maybeSingle();
      if (winner) return { status: "duplicate", offerId: winner.id };
    }
    return { status: "failed", error: "Não foi possível registrar a oferta." };
  }

  const guardianName = firstName(guardian?.full_name, "responsável");
  const isPrivate = Boolean((draftRes.data as { authorization_waived?: boolean } | null)?.authorization_waived) || (insurances ?? []).length === 0;
  const text = isPrivate
    ? `Olá, ${guardianName}! 💙\n\n` +
      `O atendimento de *${childName}* no FaçaAmigos está liberado para agendamento da 1ª avaliação.\n\n` +
      `Podemos agendar agora? Responda *1* para escolher um horário, ou *2* se preferir deixar para depois.\n\n${BRAND_LINE}`
    : `Olá, ${guardianName}! 💙\n\n` +
      `O plano de saúde autorizou o atendimento de *${childName}* no FaçaAmigos.\n\n` +
      `Podemos agendar a 1ª avaliação agora? Responda *1* para escolher um horário, ou *2* se preferir deixar para depois.\n\n${BRAND_LINE}`;

  const contentSid = getTwilioContentSidForCategory("agendamento_avaliacao");
  const send = await sendAndLog({
    patientId: params.patientId,
    phoneE164: phone,
    text,
    ...(contentSid ? { contentSid, contentVariables: { "1": guardianName, "2": childName } } : {}),
  });

  if (!send.success) {
    const error = contentSid
      ? (send.error ?? "Falha ao enviar o template.")
      : "Template de abertura não configurado (TWILIO_EVAL_OFFER_TEMPLATE_CONTENT_SID) e a janela de 24h está fechada.";
    await admin.from("evaluation_offers").update({ status: "falhou", last_error: error, updated_at: new Date().toISOString() }).eq("id", offer.id);
    return { status: "failed", offerId: offer.id, error };
  }

  await admin.from("evaluation_offers").update({ first_message_sid: send.messageId ?? null, updated_at: new Date().toISOString() }).eq("id", offer.id);
  await admin.from("chatbot_sessions").upsert(
    {
      phone_number: phone,
      flow: EVAL_OFFER_FLOW,
      lead_id: null,
      current_step: STEP_INTEREST,
      collected_data: { offer_id: offer.id, child_name: childName },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number" },
  );

  return { status: "sent", offerId: offer.id };
}

/**
 * Dispara a oferta automática de agendamento da sessão de devolutiva via
 * WhatsApp assim que o avaliador confirma o término das avaliações do paciente.
 * Regras: 2 opções de data/horário a partir de D+3, com qualquer avaliador livre.
 */
export async function startDevolutivaOffer(params: {
  patientId: string;
  clinicId?: string;
}): Promise<StartOfferResult> {
  const admin = loose();
  const clinicId = params.clinicId ?? DEV_CLINIC_ID;

  const { data: existing } = await admin
    .from("evaluation_offers")
    .select("id")
    .eq("patient_id", params.patientId)
    .eq("offer_kind", "devolutiva")
    .in("status", OPEN_OFFER_STATUSES)
    .limit(1)
    .maybeSingle();
  if (existing) return { status: "duplicate", offerId: existing.id };

  const nowIso = new Date().toISOString();
  const [{ data: patient }, { data: guardians }, { data: futureDevolutivas }] = await Promise.all([
    admin.from("patients").select("full_name").eq("id", params.patientId).maybeSingle(),
    admin.from("guardians").select("full_name, phone, is_financial").eq("patient_id", params.patientId),
    admin
      .from("appointments")
      .select("id")
      .eq("patient_id", params.patientId)
      .eq("is_patient_feedback", true)
      .in("status", ["agendada", "confirmada"])
      .gt("ends_at", nowIso)
      .limit(1),
  ]);

  if ((futureDevolutivas ?? []).length > 0) {
    return { status: "already_evaluated", error: "Esta criança já tem uma sessão de devolutiva agendada." };
  }

  const guardianList = (guardians ?? []) as { full_name: string | null; phone: string | null; is_financial: boolean | null }[];
  const guardian = guardianList.find((g) => g.is_financial && g.phone) ?? guardianList.find((g) => g.phone);
  const phone = formatE164Phone(guardian?.phone ?? "");
  const childName = (patient as { full_name?: string } | null)?.full_name ?? "seu(sua) filho(a)";
  const minOfferDate = devolutivaMinOfferDate(todayInTimeZone(CLINIC_TIMEZONE));

  const recordFailure = async (status: "falhou" | "sem_horario", error: string) => {
    const { data } = await admin
      .from("evaluation_offers")
      .insert({
        clinic_id: clinicId,
        patient_id: params.patientId,
        offer_kind: "devolutiva",
        min_offer_date: minOfferDate,
        phone_e164: phone || "-",
        status,
        last_error: error,
      })
      .select("id")
      .maybeSingle();
    return data?.id as string | undefined;
  };

  if (!phone) {
    const offerId = await recordFailure("falhou", "Responsável sem telefone cadastrado.");
    return { status: "no_phone", offerId, error: "Responsável sem telefone cadastrado." };
  }

  const { data: session } = await admin.from("chatbot_sessions").select("current_step, flow, updated_at, collected_data").eq("phone_number", phone).maybeSingle();
  const free = isPhoneFreeForOffer(session, EVAL_OFFER_FLOW, Date.now(), childName);
  if (!free) {
    const error = "Este telefone está em outro atendimento automático no momento.";
    const offerId = await recordFailure("falhou", error);
    return { status: "busy", offerId, error };
  }

  const probe = await computeEvaluationOfferSlots(admin, clinicId, {
    page: 0,
    minDate: minOfferDate,
    pageSize: DEVOLUTIVA_OFFER_PAGE_SIZE,
    preferDistinctDays: true,
  });
  if (probe.length === 0) {
    const error = "Nenhum horário livre de devolutiva a partir de 3 dias nos próximos 21 dias.";
    const offerId = await recordFailure("sem_horario", error);
    return { status: "no_slots", offerId, error };
  }

  const now = Date.now();
  const { data: offer, error: insertError } = await admin
    .from("evaluation_offers")
    .insert({
      clinic_id: clinicId,
      patient_id: params.patientId,
      offer_kind: "devolutiva",
      min_offer_date: minOfferDate,
      phone_e164: phone,
      status: "aguardando_interesse",
      sent_at: new Date(now).toISOString(),
      expires_at: new Date(now + EXPIRE_AFTER_MS).toISOString(),
    })
    .select("id")
    .maybeSingle();

  if (insertError || !offer) {
    if (insertError?.code === "23505") {
      const { data: winner } = await admin
        .from("evaluation_offers")
        .select("id")
        .eq("patient_id", params.patientId)
        .eq("offer_kind", "devolutiva")
        .in("status", OPEN_OFFER_STATUSES)
        .limit(1)
        .maybeSingle();
      if (winner) return { status: "duplicate", offerId: winner.id };
    }
    return { status: "failed", error: "Não foi possível registrar a oferta de devolutiva." };
  }

  const guardianName = firstName(guardian?.full_name, "responsável");
  const text =
    `Olá, ${guardianName}! 💙\n\n` +
    `Finalizamos todas as avaliações de *${childName}* no FaçaAmigos e já podemos agendar a *sessão de devolutiva*.\n\n` +
    `Podemos enviar 2 opções de data para você escolher? Responda *1* para ver os horários, ou *2* se preferir deixar para depois.\n\n${BRAND_LINE}`;

  const contentSid = getTwilioContentSidForCategory("agendamento_devolutiva");
  const send = await sendAndLog({
    patientId: params.patientId,
    phoneE164: phone,
    text,
    ...(contentSid ? { contentSid, contentVariables: { "1": guardianName, "2": childName } } : {}),
  });

  if (!send.success) {
    const error = contentSid
      ? (send.error ?? "Falha ao enviar o template de devolutiva.")
      : "Template de devolutiva não configurado (TWILIO_DEVOLUTIVA_OFFER_TEMPLATE_CONTENT_SID) e a janela de 24h está fechada.";
    await admin.from("evaluation_offers").update({ status: "falhou", last_error: error, updated_at: new Date().toISOString() }).eq("id", offer.id);
    return { status: "failed", offerId: offer.id, error };
  }

  await admin.from("evaluation_offers").update({ first_message_sid: send.messageId ?? null, updated_at: new Date().toISOString() }).eq("id", offer.id);
  await admin.from("chatbot_sessions").upsert(
    {
      phone_number: phone,
      flow: EVAL_OFFER_FLOW,
      lead_id: null,
      current_step: STEP_INTEREST,
      collected_data: { offer_id: offer.id, child_name: childName, offer_kind: "devolutiva" },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number" },
  );

  return { status: "sent", offerId: offer.id };
}

// ---------------------------------------------------------------------------
// 2. Respostas do responsável
// ---------------------------------------------------------------------------

export type EvaluationOfferBotResult = { handled: boolean; replyMessage: string };

async function setSessionIdle(phone: string) {
  await resetChatbotSession(createAdminClient(), phone, "full");
}

async function escalateToHuman(phone: string, reason: string) {
  const admin = createAdminClient();
  const { data: conversation } = await admin
    .from("twilio_conversations")
    .select("id")
    .eq("phone_number", phone)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (conversation) {
    // Só o pedido explícito de atendente é retomável: "sem mais horários" e respostas
    // inválidas não têm o que continuar. A foto sai ANTES de a sessão ser liberada abaixo.
    const resume = reason === "pediu_humano" ? await captureResumeSnapshot(phone) : null;
    const { escalateConversation } = await import("@/lib/twilio-faq-bot");
    await escalateConversation(conversation.id, "pediu_humano", resume).catch((err) => console.error("[Evaluation Offer] escalonamento:", reason, err));
  }
  // Sessão livre: a conversa passa a ser do atendente.
  await setSessionIdle(phone);
}

export async function processEvaluationOfferStep(params: {
  from: string;
  body: string;
  buttonPayload?: string | null;
  listId?: string | null;
}): Promise<EvaluationOfferBotResult> {
  const NOT_HANDLED: EvaluationOfferBotResult = { handled: false, replyMessage: "" };
  const phone = formatE164Phone(params.from.replace("whatsapp:", ""));
  const admin = loose();

  const { data: session } = await admin.from("chatbot_sessions").select("*").eq("phone_number", phone).maybeSingle();
  if (!session || session.flow !== EVAL_OFFER_FLOW) return NOT_HANDLED;

  const offerId = (session.collected_data as { offer_id?: string } | null)?.offer_id;
  const { data: offer } = offerId ? await admin.from("evaluation_offers").select("*").eq("id", offerId).maybeSingle() : { data: null };
  const row = offer as OfferRow | null;

  // Oferta sumiu ou já terminou (expirou, cancelada, confirmada): libera a sessão e deixa os outros bots responderem.
  if (!row || !(OPEN_OFFER_STATUSES as readonly string[]).includes(row.status)) {
    await setSessionIdle(phone);
    return NOT_HANDLED;
  }

  const touch = (patch: Record<string, unknown>) =>
    admin.from("evaluation_offers").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id);

  const registerInvalid = async (hint: string): Promise<EvaluationOfferBotResult> => {
    const attempts = row.invalid_attempts + 1;
    await touch({ invalid_attempts: attempts });
    if (attempts > MAX_INVALID_REPLIES) {
      await escalateToHuman(phone, "respostas_invalidas");
      return { handled: true, replyMessage: "Não consegui entender sua resposta. 💙 Vou chamar um atendente da nossa equipe para te ajudar por aqui." };
    }
    return { handled: true, replyMessage: hint };
  };

  const isDevolutiva = isDevolutivaOffer(row);
  const kindLabel = isDevolutiva ? "sessão de devolutiva" : "1ª avaliação";

  const cancel = async (): Promise<EvaluationOfferBotResult> => {
    await touch({ status: "cancelado" });
    if (!isDevolutiva) await closeGroupMembers(admin, phone, "cancelado", row.id);
    await setSessionIdle(phone);
    return { handled: true, replyMessage: `Tudo bem! 💙 Quando quiser agendar a ${kindLabel}, é só nos chamar por aqui.` };
  };

  // --- Passo 1: quer agendar? -------------------------------------------------
  if (session.current_step === STEP_INTEREST) {
    const reply = parseInterestReply({ body: params.body, buttonPayload: params.buttonPayload });
    if (reply.kind === "stop" || reply.kind === "no") return cancel();
    if (reply.kind === "human") {
      await escalateToHuman(phone, "pediu_humano");
      return { handled: true, replyMessage: "Certo! 💙 Vou chamar um atendente da nossa equipe para te ajudar por aqui." };
    }
    if (reply.kind !== "yes") {
      return registerInvalid(`Para agendar a ${kindLabel}, responda *1*. Se preferir deixar para depois, responda *2*.`);
    }

    const members = isDevolutiva ? [] : await findGroupMembers(admin, phone, row.id);
    const groupIds = [row.id, ...members.map((m) => m.id)];
    const slots = await computeEvaluationOfferSlots(admin, row.clinic_id, {
      page: 0,
      groupSize: groupIds.length,
      ...slotOptionsForRow(row),
    });
    if (slots.length === 0) {
      const lastError = groupIds.length > 1 ? "Nenhum horário seguido livre para os irmãos." : "Nenhum horário livre no momento da resposta.";
      await admin.from("evaluation_offers").update({ status: "sem_horario", last_error: lastError, updated_at: new Date().toISOString() }).in("id", groupIds);
      await setSessionIdle(phone);
      return { handled: true, replyMessage: `No momento não temos horários livres para a ${kindLabel}. 💙 Nossa equipe vai entrar em contato assim que abrir uma vaga.` };
    }

    await touch({ status: "aguardando_escolha", offered_slots: slots, page: 0, invalid_attempts: 0, offer_anchor_date: anchorOf(slots) });
    if (members.length > 0) {
      await admin.from("evaluation_offers").update({ status: "aguardando_escolha", updated_at: new Date().toISOString() }).in("id", members.map((m) => m.id));
    }
    await admin
      .from("chatbot_sessions")
      .update({ current_step: STEP_CHOICE, collected_data: { ...(session.collected_data as object), group_offer_ids: groupIds }, updated_at: new Date().toISOString() })
      .eq("phone_number", phone);
    const intro = isDevolutiva
      ? "Ótimo! 💙 Escolha uma das opções de data para a sessão de devolutiva:"
      : "Ótimo! 💙 Escolha o melhor horário para a 1ª avaliação:";
    await sendSlotList(row, slots, await groupIntro(admin, groupIds, intro));
    return { handled: true, replyMessage: "" };
  }

  // --- Passo 2: escolha do horário --------------------------------------------
  if (session.current_step === STEP_CHOICE) {
    const slots = row.offered_slots ?? [];
    const groupIds = (session.collected_data as { group_offer_ids?: string[] } | null)?.group_offer_ids ?? [row.id];
    const groupSize = slots[0]?.companions ? slots[0].companions.length + 1 : 1;
    const reply = parseSlotReply({ body: params.body, buttonPayload: params.buttonPayload, listId: params.listId }, slots);

    if (reply.kind === "stop") return cancel();
    if (reply.kind === "resend") {
      await sendSlotList(row, slots, await groupIntro(admin, groupIds, `Estes são os horários disponíveis para a ${kindLabel}:`));
      return { handled: true, replyMessage: "" };
    }
    if (reply.kind === "human") {
      await escalateToHuman(phone, "pediu_humano");
      return { handled: true, replyMessage: "Certo! 💙 Vou chamar um atendente da nossa equipe para te ajudar por aqui." };
    }

    if (reply.kind === "none") {
      const nextPage = row.page + 1;
      const next = canResuggest(row.page)
        ? await computeEvaluationOfferSlots(admin, row.clinic_id, {
            page: nextPage,
            anchorDate: row.offer_anchor_date,
            groupSize,
            ...slotOptionsForRow(row),
          })
        : [];
      if (next.length === 0) {
        await escalateToHuman(phone, "sem_mais_horarios");
        return { handled: true, replyMessage: "Essas eram as opções mais próximas que consigo mostrar por aqui. 💙 Vou chamar um atendente para encontrar a melhor data com vocês." };
      }
      await touch({ offered_slots: next, page: nextPage, invalid_attempts: 0 });
      await sendSlotList(
        { ...row, page: nextPage },
        next,
        await groupIntro(admin, groupIds, canResuggest(nextPage) ? "Claro! Aqui estão outras opções:" : "Claro! Estas são as últimas opções que consigo mostrar por aqui:"),
      );
      return { handled: true, replyMessage: "" };
    }

    if (reply.kind === "slot") {
      const chosen = slots.find((s) => s.index === reply.index);
      if (!chosen) return registerInvalid("Responda apenas com o *número* do horário desejado.");

      // Um horário por criança, na ordem do grupo; se algum falhar, desfaz os já reservados (nada de irmão pela metade).
      const parts = [{ offerId: groupIds[0], ...chosen }, ...(chosen.companions ?? []).map((c, i) => ({ offerId: groupIds[i + 1], ...c }))];
      const booked: string[] = [];
      let failed: { conflict?: boolean } | null = null;
      for (const part of parts) {
        const { data: booking } = await admin.rpc("book_evaluation_offer_slot_atomic", {
          p_offer_id: part.offerId,
          p_therapist_id: part.therapist_id,
          p_room_id: part.room_id,
          p_starts_at: part.starts_at,
          p_ends_at: part.ends_at,
        });
        const result = booking as { success: boolean; conflict?: boolean; error?: string } | null;
        if (!result?.success) {
          failed = { conflict: result?.conflict };
          break;
        }
        booked.push(part.offerId);
      }

      if (!failed) {
        await setSessionIdle(phone);
        const when = parts.length > 1 ? `📅 ${chosen.label}\n_(em sequência, na ordem em que foram cadastrados)_` : `📅 ${chosen.label}`;
        return {
          handled: true,
          replyMessage:
            `⏳ *Horário reservado!*\n\n${when}\n\n` +
            `Nossa supervisão vai confirmar em instantes e você receberá a confirmação final por aqui. 💙`,
        };
      }
      for (const id of booked) await admin.rpc("reject_evaluation_offer", { p_offer_id: id });

      if (failed.conflict) {
        // Horário tomado por outra família (ou fora da janela): recalcula a lista em vez de repetir a velha.
        const fresh = await computeEvaluationOfferSlots(admin, row.clinic_id, {
          page: 0,
          anchorDate: row.offer_anchor_date,
          groupSize,
          ...slotOptionsForRow(row),
        });
        if (fresh.length === 0) {
          await escalateToHuman(phone, "sem_mais_horarios");
          return { handled: true, replyMessage: "Esse horário acabou de ser reservado e não temos outros livres agora. 💙 Vou chamar um atendente para te ajudar." };
        }
        // Mantém `page`: conflito de reserva não devolve rodadas ao responsável.
        await touch({ offered_slots: fresh, invalid_attempts: 0 });
        await sendSlotList(row, fresh, await groupIntro(admin, groupIds, "⚠️ Esse horário acabou de ser reservado por outra família. Estas são as opções livres agora:"));
        return { handled: true, replyMessage: "" };
      }

      return { handled: true, replyMessage: "Não consegui reservar agora. 💙 Tente novamente em instantes." };
    }

    return registerInvalid("Responda apenas com o *número* do horário desejado (ou toque em *Ver horários*).");
  }

  // Oferta aguardando a supervisão: o responsável escreveu de novo.
  return NOT_HANDLED;
}

// ---------------------------------------------------------------------------
// 3. Supervisão
// ---------------------------------------------------------------------------

export async function getActiveOfferForAppointment(appointmentId: string): Promise<{ id: string; patient_id: string } | null> {
  const { data } = await loose()
    .from("evaluation_offers")
    .select("id, patient_id")
    .eq("appointment_id", appointmentId)
    .eq("status", "aguardando_supervisor")
    .maybeSingle();
  return data ?? null;
}

/**
 * Cancela a oferta que ainda espera o responsável (convite ou escolha do horário)
 * e libera o telefone no bot. O update é condicional ao status: se o responsável
 * escolheu um horário no meio do caminho, nada é cancelado.
 */
export async function cancelEvaluationOffer(offerId: string): Promise<{ success: boolean; error?: string }> {
  const admin = loose();
  const { data: cancelled } = await admin
    .from("evaluation_offers")
    .update({ status: "cancelado", updated_at: new Date().toISOString() })
    .eq("id", offerId)
    .in("status", OFFER_AWAITING_FAMILY_STATUSES)
    .select("phone_e164");
  const row = (cancelled as { phone_e164: string }[] | null)?.[0];
  if (!row) return { success: false, error: "Esta oferta não está mais aguardando o responsável." };

  await closeGroupMembers(admin, row.phone_e164, "cancelado", offerId);
  await resetChatbotSession(admin, row.phone_e164, "full", EVAL_OFFER_FLOW);
  return { success: true };
}

/**
 * Chamado antes de qualquer agendamento manual de 1ª avaliação: a oferta
 * automática viva da criança é cancelada, senão o responsável ainda poderia
 * escolher um horário (2ª avaliação) e receber lembrete/confirmação em dobro.
 * Se ele já escolheu (aguardando_supervisor), já existe um horário reservado: recusa.
 */
export async function releaseOfferForManualScheduling(
  patientId: string,
  offerKind: OfferKind = "avaliacao",
): Promise<{ success: true } | { success: false; error: string }> {
  const { data } = await loose()
    .from("evaluation_offers")
    .select("id, status")
    .eq("patient_id", patientId)
    .eq("offer_kind", offerKind)
    .in("status", OPEN_OFFER_STATUSES)
    .limit(1)
    .maybeSingle();
  const live = data as { id: string; status: string } | null;
  if (!live) return { success: true };

  const blocked = {
    success: false as const,
    error: "O responsável já escolheu um horário pelo WhatsApp. Confirme ou recuse o card provisório na grade.",
  };
  if (live.status === "aguardando_supervisor") return blocked;

  const cancelled = await cancelEvaluationOffer(live.id);
  // Falhou o cancelamento = o responsável escolheu no meio do caminho.
  return cancelled.success ? { success: true } : blocked;
}

/** Depois que a supervisão recusa: gera e envia uma nova lista ao responsável. */
export async function reofferAfterRejection(offerId: string): Promise<{ success: boolean; error?: string }> {
  const admin = loose();
  const { data } = await admin.from("evaluation_offers").select("*").eq("id", offerId).maybeSingle();
  const row = data as OfferRow | null;
  if (!row || row.status !== "aguardando_escolha") return { success: false, error: "Oferta não está aguardando escolha." };

  const isDevolutiva = isDevolutivaOffer(row);
  const slots = await computeEvaluationOfferSlots(admin, row.clinic_id, { page: 0, ...slotOptionsForRow(row) });
  if (slots.length === 0) return { success: false, error: "Nenhum horário livre para reofertar." };

  await admin.from("evaluation_offers").update({ offered_slots: slots, page: 0, offer_anchor_date: anchorOf(slots), updated_at: new Date().toISOString() }).eq("id", offerId);
  await admin.from("chatbot_sessions").upsert(
    { phone_number: row.phone_e164, flow: EVAL_OFFER_FLOW, lead_id: null, current_step: STEP_CHOICE, collected_data: { offer_id: offerId, offer_kind: row.offer_kind ?? "avaliacao" }, updated_at: new Date().toISOString() },
    { onConflict: "phone_number" },
  );
  const intro = isDevolutiva
    ? "Precisamos reagendar a sessão de devolutiva. 💙 Estas são as novas opções:"
    : "Precisamos reagendar a 1ª avaliação. 💙 Estas são as novas opções:";
  const send = await sendSlotList(row, slots, intro);
  return send.success ? { success: true } : { success: false, error: send.error };
}

/**
 * Botão "Reenviar horários" do operador: devolve ao fluxo automático o responsável cuja oferta ficou parada.
 * - aguardando_escolha: recalcula os horários livres, zera as respostas inválidas, renova o prazo de 48h,
 *   recria a sessão e reenvia a lista.
 * - aguardando_interesse: cancela a oferta parada e dispara um convite novo (template, vale fora das 24h).
 * - aguardando_supervisor: recusa, já existe horário reservado esperando confirmação.
 */
export async function resumeStalledEvaluationOffer(patientId: string): Promise<{ success: true } | { success: false; error: string }> {
  const admin = loose();
  const { data } = await admin
    .from("evaluation_offers")
    .select("*")
    .eq("patient_id", patientId)
    .eq("offer_kind", "avaliacao")
    .in("status", [...OPEN_OFFER_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = data as (OfferRow & { draft_id?: string | null }) | null;
  if (!row) return { success: false, error: "Não há oferta de horários aberta para este paciente. Use Enviar horários da 1ª avaliação." };
  if (row.status === "aguardando_supervisor") {
    return { success: false, error: "O responsável já escolheu um horário. Confirme ou recuse o card provisório na Agenda 1ª Avaliação." };
  }

  // Tira a conversa da fila de "precisa de atendente": o responsável volta a ser atendido pelo fluxo.
  await admin
    .from("twilio_conversations")
    .update({ is_bot_active: true, status: "open", escalation_reason: null, handoff_resume: null })
    .eq("phone_number", row.phone_e164);

  if (row.status === "aguardando_interesse") {
    const cancelled = await cancelEvaluationOffer(row.id);
    if (!cancelled.success) return { success: false, error: cancelled.error ?? "Não foi possível reiniciar a oferta." };
    const res = await startEvaluationOffer({ patientId, draftId: row.draft_id ?? null });
    return res.status === "sent" ? { success: true } : { success: false, error: res.status === "failed" ? res.error : "Não foi possível reenviar o convite." };
  }

  // Irmãos entram na oferta de quem recebeu a mensagem (sent_at preenchido); a deles não é reenviada sozinha.
  if (!row.sent_at) {
    return { success: false, error: "Este paciente está na oferta do irmão. Reenvie os horários pela conversa do primeiro irmão." };
  }

  const members = await findGroupMembers(admin, row.phone_e164, row.id);
  const groupIds = [row.id, ...members.map((m) => m.id)];
  const slots = await computeEvaluationOfferSlots(admin, row.clinic_id, { page: 0, groupSize: groupIds.length, ...slotOptionsForRow(row) });
  if (slots.length === 0) return { success: false, error: "Nenhum horário livre agora. Agende manualmente ou tente de novo quando abrir vaga." };

  const now = new Date().toISOString();
  await admin
    .from("evaluation_offers")
    .update({ offered_slots: slots, page: 0, invalid_attempts: 0, offer_anchor_date: anchorOf(slots), sent_at: now, reminder_sent_at: null, last_error: null, updated_at: now })
    .eq("id", row.id);
  await admin.from("chatbot_sessions").upsert(
    {
      phone_number: row.phone_e164,
      flow: EVAL_OFFER_FLOW,
      lead_id: null,
      current_step: STEP_CHOICE,
      collected_data: { offer_id: row.id, offer_kind: "avaliacao", group_offer_ids: groupIds },
      updated_at: now,
    },
    { onConflict: "phone_number" },
  );
  const send = await sendSlotList(row, slots, await groupIntro(admin, groupIds, "Vamos retomar o agendamento da 1ª avaliação. 💙 Escolha o melhor horário:"));
  return send.success ? { success: true } : { success: false, error: send.error ?? "Não foi possível enviar a lista de horários." };
}

// ---------------------------------------------------------------------------
// 4. Cron: lembrete (24h) e expiração (48h)
// ---------------------------------------------------------------------------

export async function tickEvaluationOffers(nowMs: number = Date.now()): Promise<{ reminded: number; expired: number }> {
  const admin = loose();
  const { data } = await admin
    .from("evaluation_offers")
    .select("*")
    .in("status", OFFER_AWAITING_FAMILY_STATUSES)
    .not("sent_at", "is", null);
  const rows = (data ?? []) as OfferRow[];

  let reminded = 0;
  let expired = 0;
  for (const row of rows) {
    const age = nowMs - new Date(row.sent_at as string).getTime();

    if (age >= EXPIRE_AFTER_MS) {
      await admin.from("evaluation_offers").update({ status: "expirado", updated_at: new Date(nowMs).toISOString() }).eq("id", row.id);
      await closeGroupMembers(admin, row.phone_e164, "expirado", row.id);
      const { data: session } = await admin.from("chatbot_sessions").select("flow, collected_data").eq("phone_number", row.phone_e164).maybeSingle();
      if (session?.flow === EVAL_OFFER_FLOW && (session.collected_data as { offer_id?: string } | null)?.offer_id === row.id) {
        await setSessionIdle(row.phone_e164);
      }
      expired++;
      continue;
    }

    if (age >= REMINDER_AFTER_MS && !row.reminder_sent_at) {
      // Conta desde o último contato do responsável (resposta dele ou o nosso envio),
      // não só desde o template: quem acabou de responder ainda está dentro da janela.
      if ((await msSinceLastContact(admin, row, nowMs)) < REMINDER_AFTER_MS) continue;
      const { guardianName, childName } = await getOfferNames(admin, row.patient_id);
      const isDevolutiva = isDevolutivaOffer(row);
      const text = isDevolutiva
        ? `Olá, ${guardianName}! 💙\n\n` +
          `Ainda aguardamos sua resposta para agendar a sessão de devolutiva de *${childName}*. ` +
          (row.status === "aguardando_interesse"
            ? `Responda *1* para ver as 2 opções de data, ou *2* se preferir deixar para depois.`
            : `As opções continuam disponíveis: responda com o *número* da data que preferir.`) +
          `\n\n${BRAND_LINE}`
        : `Olá, ${guardianName}! 💙\n\n` +
          `Ainda aguardamos sua resposta para agendar a 1ª avaliação de *${childName}*, autorizada pelo plano de saúde. ` +
          // Em texto livre, "1" já é o 1º horário de quem recebeu a lista; os botões do template (Ver horários) valem nos dois estados.
          (row.status === "aguardando_interesse"
            ? `Responda *1* para ver os horários, ou *2* se preferir deixar para depois.`
            : `Os horários continuam disponíveis: responda com o *número* do horário que preferir.`) +
          `\n\n${BRAND_LINE}`;
      const contentSid = getTwilioContentSidForCategory(isDevolutiva ? "lembrete_devolutiva" : "lembrete_avaliacao");
      const send = await sendAndLog({
        patientId: row.patient_id,
        phoneE164: row.phone_e164,
        text,
        ...(contentSid ? { contentSid, contentVariables: { "1": guardianName, "2": childName } } : {}),
      });
      await admin
        .from("evaluation_offers")
        .update({ reminder_sent_at: new Date(nowMs).toISOString(), last_error: send.success ? null : (send.error ?? "Falha no lembrete."), updated_at: new Date(nowMs).toISOString() })
        .eq("id", row.id);
      if (send.success) reminded++;
    }
  }
  return { reminded, expired };
}
