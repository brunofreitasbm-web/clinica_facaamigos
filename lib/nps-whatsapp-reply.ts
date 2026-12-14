import type { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_WEBSITE } from "@/lib/clinic-identity";
import {
  NPS_MESSAGES,
  averageScore,
  isCommentWindowOpen,
  isDetractor,
  isSkipComment,
  looksLikeScoreAttempt,
  npsCommentRequest,
  npsFinalMessage,
  npsStepOf,
  parseNpsScore,
  type NpsReplyState,
} from "@/lib/nps-reply-pure";

type Admin = ReturnType<typeof createAdminClient>;

export type NpsReplyResult = { handled: false } | { handled: true; replyMessage: string; intent: string };

const NPS_REPLY_WINDOW_DAYS = 14;

type Row = {
  id: string;
  score_espaco: number | null;
  score_equipe: number | null;
  comment_requested_at: string | null;
  feedback_text: string | null;
  responded_at: string | null;
};

function stateOf(r: Row): NpsReplyState {
  return {
    scoreEspaco: r.score_espaco,
    scoreEquipe: r.score_equipe,
    commentRequestedAt: r.comment_requested_at,
    feedbackText: r.feedback_text,
    respondedAt: r.responded_at,
  };
}

/**
 * Resposta do responsável à pesquisa de espaço e equipe pelo WhatsApp.
 * Acha a pesquisa mais recente do responsável (últimos 14 dias) que ainda está
 * sem resposta ou aguardando o comentário e avança uma etapa por mensagem.
 * Mensagem que não é resposta (não é nota nem comentário esperado) passa adiante
 * sem ser consumida, para o resto do bot funcionar normalmente.
 */
export async function handleNpsReply(input: {
  supabase: Admin;
  guardianId: string | null;
  body: string;
  buttonPayload?: string | null;
  hasMedia: boolean;
  nowMs?: number;
  appUrl?: string;
}): Promise<NpsReplyResult> {
  const { supabase, guardianId, body, buttonPayload, hasMedia } = input;
  if (!guardianId || hasMedia) return { handled: false };
  const nowMs = input.nowMs ?? Date.now();
  const appUrl = input.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? CLINIC_WEBSITE;
  const since = new Date(nowMs - NPS_REPLY_WINDOW_DAYS * 86400000).toISOString();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const { data: rows } = await db
    .from("nps_surveys")
    .select("id, score_espaco, score_equipe, comment_requested_at, feedback_text, responded_at")
    .eq("guardian_id", guardianId)
    .eq("trigger_type", "evaluation")
    .gte("dispatched_at", since)
    .or("responded_at.is.null,comment_requested_at.not.is.null")
    .order("dispatched_at", { ascending: false })
    .limit(1);
  const survey: Row | undefined = rows?.[0];
  if (!survey) return { handled: false };

  const step = npsStepOf(stateOf(survey));
  const reply = (replyMessage: string, intent: string): NpsReplyResult => ({ handled: true, replyMessage, intent });

  if (step === "concluida") return { handled: false };

  if (step === "comentario") {
    if (!isCommentWindowOpen(survey.comment_requested_at, nowMs)) return { handled: false };
    const text = body.trim();
    if (!text) return { handled: false };
    const skip = isSkipComment(text);
    const patch = skip ? { comment_requested_at: null } : { feedback_text: text.slice(0, 1000) };
    const { error } = await db.from("nps_surveys").update(patch).eq("id", survey.id).not("comment_requested_at", "is", null);
    if (error) throw error;
    return reply(npsFinalMessage(appUrl), "nps_comentario");
  }

  const score = parseNpsScore(body, buttonPayload);
  if (score == null) {
    // Número fora de 1 a 5 é tentativa de resposta; o resto segue para o bot (exceto texto curto na etapa da equipe).
    if (/^\s*\d{1,2}\s*$/.test(body)) return reply(NPS_MESSAGES.invalida, "nps_invalida");
    // Na etapa da equipe acabamos de pedir a nota: texto curto sem pergunta é tentativa de resposta.
    if (step === "equipe" && looksLikeScoreAttempt(body)) return reply(NPS_MESSAGES.invalida, "nps_invalida");
    return { handled: false };
  }

  if (step === "espaco") {
    const { data, error } = await db
      .from("nps_surveys")
      .update({ score_espaco: score })
      .eq("id", survey.id)
      .is("score_espaco", null)
      .is("responded_at", null)
      .select("id");
    if (error) throw error;
    if (!data?.length) return { handled: false }; // respondida em paralelo (portal)
    return reply(NPS_MESSAGES.equipe, "nps_equipe");
  }

  // step === "equipe": fecha a pesquisa e pede o comentário.
  const espaco = survey.score_espaco as number;
  const detractor = isDetractor(espaco, score);
  const nowIso = new Date(nowMs).toISOString();
  const { data, error } = await db
    .from("nps_surveys")
    .update({
      score_equipe: score,
      score: averageScore(espaco, score),
      responded_at: nowIso,
      comment_requested_at: nowIso,
      ...(detractor ? { alert_status: "pending_contact" } : {}),
    })
    .eq("id", survey.id)
    .is("score_equipe", null)
    .is("responded_at", null)
    .select("id");
  if (error) throw error;
  if (!data?.length) return { handled: false };
  return reply(npsCommentRequest(detractor, appUrl), "nps_comentario_pedido");
}
