"use server";

import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getSingleRegistrationDraft } from "@/lib/reception-queue";
import { buildFilaItem, filaStageSummary } from "@/lib/fila/fila-model-pure";
import { draftToFilaSource } from "@/lib/fila/fila-source";
import type { CaseDraftInput } from "@/lib/atendimento/case-summary-pure";
import { startEvaluationOffer, resumeStalledEvaluationOffer } from "@/lib/evaluation-offer";
import { isEvaluationAlreadyDone, isOfferStalled } from "@/lib/evaluation-offer-session-pure";
import { OPEN_OFFER_STATUSES } from "@/lib/status-sets";

export type CaseSummaryData = {
  /** Guia ativa, sem oferta de horários aberta e sem 1ª avaliação marcada/feita. */
  offerPending: boolean;
  /** Oferta de horários aberta, mas o bot parou de escutar a família (respostas inválidas ou pedido de atendente). */
  offerStalled: boolean;
  draft: CaseDraftInput | null;
  patient: { fullName: string; birthDate: string | null } | null;
  insurance: { insurerName: string; planName: string | null }[];
};

/**
 * Dados do resumo do caso no painel lateral do Chat. SOMENTE LEITURA.
 *
 * Diferente de `getLeadDraftByConversationId` (actions.ts), que ABRE um rascunho se o telefone não tiver
 * um (é o clique em "Resolver pendências"), aqui abrir a conversa nunca cria nada: o painel é consultado
 * a cada conversa aberta e criar rascunho por visualização geraria processos paralelos na fila de
 * Autorizações (ver AGENTS.md, diretriz 3).
 */
export async function getCaseSummaryData(
  conversationId: string,
): Promise<({ success: true } & CaseSummaryData) | { success: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number, patient_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversation) return { success: false, error: "Conversa não encontrada." };

  // Rascunho MAIS RECENTE do telefone, de qualquer status: um rascunho já conferido ("validated")
  // mostra a etapa "Habilitado p/ agendamento", que é justamente o que a recepção quer ver.
  const { data: latest } = conversation.phone_number
    ? await supabase
        .from("registration_drafts")
        .select("id")
        .eq("source", "whatsapp")
        .eq("source_phone", conversation.phone_number)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };

  // Guia ativa + nenhuma oferta aberta + nenhuma 1ª avaliação marcada/feita = a oferta de horários nunca saiu
  // (ex.: guia entrou por fora do "Plano autorizou"). Sem isso o paciente some de todas as telas.
  const pid = conversation.patient_id;
  const today = new Date().toISOString().slice(0, 10);
  const [draftFull, patientRes, insuranceRes, guideRes, openOfferRes, evalApptRes, sessionRes] = await Promise.all([
    latest ? getSingleRegistrationDraft(supabase, latest.id, DEV_CLINIC_ID) : Promise.resolve(null),
    conversation.patient_id
      ? supabase.from("patients").select("full_name, birth_date, evaluated_at").eq("id", conversation.patient_id).maybeSingle()
      : Promise.resolve({ data: null }),
    conversation.patient_id
      ? supabase.from("patient_insurance").select("plan_name, insurers(name)").eq("patient_id", conversation.patient_id)
      : Promise.resolve({ data: [] }),
    pid
      ? supabase.from("authorizations").select("id, patient_insurance!inner(patient_id)").eq("patient_insurance.patient_id", pid).eq("status", "ativa").gte("valid_to", today).limit(1)
      : Promise.resolve({ data: [] }),
    pid
      ? // evaluation_offers não está nos tipos gerados (mesmo cast de lib/evaluation-offer.ts).
        (supabase as unknown as { from: (t: string) => any }) // eslint-disable-line @typescript-eslint/no-explicit-any
          .from("evaluation_offers").select("id, status").eq("patient_id", pid).eq("offer_kind", "avaliacao").in("status", [...OPEN_OFFER_STATUSES]).limit(1)
      : Promise.resolve({ data: [] }),
    pid
      ? supabase.from("appointments").select("status").eq("patient_id", pid).eq("is_evaluation", true)
      : Promise.resolve({ data: [] }),
    conversation.phone_number
      ? supabase.from("chatbot_sessions").select("flow").eq("phone_number", conversation.phone_number).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const offerPending =
    (guideRes.data ?? []).length > 0 &&
    (openOfferRes.data ?? []).length === 0 &&
    !isEvaluationAlreadyDone(patientRes.data, (evalApptRes.data ?? []).map((a) => a.status));

  const openOffer = ((openOfferRes.data ?? []) as { status: string }[])[0];
  const offerStalled = isOfferStalled(openOffer?.status, (sessionRes.data as { flow: string | null } | null)?.flow);

  const draft: CaseDraftInput | null = draftFull
    ? {
        id: draftFull.id,
        status: draftFull.status,
        facts: draftFull.facts,
        pipeline: {
          authorization: draftFull.pipeline.authorization,
          schedulingEnabledAt: draftFull.pipeline.schedulingEnabledAt,
          registered: draftFull.pipeline.registered,
          returned: draftFull.pipeline.returned
            ? { reason: draftFull.pipeline.returned.reason, byName: draftFull.pipeline.returned.byName }
            : null,
        },
        stage: filaStageSummary(
          buildFilaItem(
            draftToFilaSource(draftFull, {
              id: draftFull.id,
              patientName: draftFull.patientName ?? "",
              assignedToId: null,
              assignedToName: null,
              overdue: false,
              postponed: false,
            }),
            Date.now(),
          ),
        ),
        missingCount: draftFull.pendencies.missingCount,
        missingSummary: draftFull.pendencies.summary,
        filesCount: draftFull.files.length,
      }
    : null;

  const patientRow = patientRes.data;
  const insurance = (insuranceRes.data ?? []).map((row) => {
    const insurer = Array.isArray(row.insurers) ? row.insurers[0] : row.insurers;
    return { insurerName: insurer?.name ?? "Plano de Saúde", planName: row.plan_name };
  });

  return {
    success: true,
    draft,
    patient: patientRow ? { fullName: patientRow.full_name, birthDate: patientRow.birth_date } : null,
    insurance,
    offerPending,
    offerStalled,
  };
}

/** Devolve ao fluxo automático a família cuja oferta de horários ficou parada ("Reenviar horários"). */
export async function resendEvaluationOfferFromChat(
  conversationId: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data: conversation } = await supabase.from("twilio_conversations").select("patient_id").eq("id", conversationId).maybeSingle();
  if (!conversation?.patient_id) return { success: false, error: "Conversa sem paciente vinculado." };
  return resumeStalledEvaluationOffer(conversation.patient_id);
}

/** Envia ao responsável a oferta de horários da 1ª avaliação (mesmo disparo do "Plano autorizou"). Idempotente. */
export async function sendEvaluationOfferFromChat(
  conversationId: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("patient_id, phone_number")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversation?.patient_id) return { success: false, error: "Conversa sem paciente vinculado." };

  // Mesma pré-condição do botão (guia ativa e vigente); oferta aberta e 1ª avaliação já feita o próprio disparo recusa.
  const { data: guide } = await supabase
    .from("authorizations")
    .select("id, patient_insurance!inner(patient_id)")
    .eq("patient_insurance.patient_id", conversation.patient_id)
    .eq("status", "ativa")
    .gte("valid_to", new Date().toISOString().slice(0, 10))
    .limit(1);
  if (!guide?.length) return { success: false, error: "Este paciente não tem guia ativa. Cadastre a guia antes de enviar os horários." };

  const { data: draft } = await supabase
    .from("registration_drafts")
    .select("id")
    .eq("patient_id", conversation.patient_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const res = await startEvaluationOffer({ patientId: conversation.patient_id, draftId: draft?.id ?? null });
  if (res.status === "sent" || res.status === "duplicate") return { success: true };
  return { success: false, error: res.error };
}
