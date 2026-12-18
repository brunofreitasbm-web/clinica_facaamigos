// Aviso imediato do bot quando a pessoa cita o plano IASEP: a agenda do convênio
// está lotada e o agendamento só volta na data abaixo. Regra pura (sem I/O, sem
// imports com "@/"), testada em tests/iasep-agenda-notice-pure.test.ts.

import { stripDiacritics } from "./text-normalize.ts";

/** Marca gravada em messages.intent: é com ela que o aviso sai uma vez só por conversa. */
export const IASEP_NOTICE_INTENT = "aviso_agenda_iasep";

/** Dia em que o agendamento do IASEP volta (texto e data juntos, para não divergirem). */
export const IASEP_AGENDA_RESUMES_AT = "2027-01-04";
const IASEP_AGENDA_RESUMES_LABEL = "4 de janeiro de 2027";

export const IASEP_NOTICE_REPLY =
  "Obrigado pelo contato! 💙 No momento a agenda do *IASEP* está lotada. " +
  `Vamos retomar o agendamento a partir de *${IASEP_AGENDA_RESUMES_LABEL}*.\n\n` +
  "Quer entrar na *lista de espera*? Digite *1*. 🧩";

const IASEP_WORD = /\biasep\b/;

function normalize(text: string): string {
  return stripDiacritics(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** A mensagem cita o plano IASEP ("IAsEP", "iasep", "plano do Iasep")? */
export function mentionsIasep(text: string): boolean {
  return IASEP_WORD.test(normalize(text));
}

/** O nome de um convênio cadastrado é o IASEP? */
export function isIasepInsurerName(name: string | null | undefined): boolean {
  return IASEP_WORD.test(normalize(name ?? ""));
}

/** Depois do dia de retomada o aviso deixa de valer sozinho (sem precisar de novo deploy). */
export function isIasepNoticeActive(now: Date): boolean {
  return now.toISOString().slice(0, 10) < IASEP_AGENDA_RESUMES_AT;
}

// ── Lista de espera do IASEP ────────────────────────────────────────────────
// Depois do aviso, a família digita 1 (ou ainda "lista de espera", texto do aviso
// antigo) e o bot pede os dados da criança numa mensagem só. A resposta seguinte
// entra na lista (tabela whatsapp_waitlist), que a recepção vê em
// /recepcao/lista-espera.

/** Bot pediu os dados da criança para a lista de espera. */
export const IASEP_WAITLIST_ASK_INTENT = "lista_espera_iasep_coleta";
/** Família registrada na lista de espera. */
export const IASEP_WAITLIST_DONE_INTENT = "lista_espera_iasep_registrada";
/** Rótulo do plano gravado na lista. */
export const IASEP_WAITLIST_PLAN = "IASEP";

export const IASEP_WAITLIST_ASK_REPLY =
  "Ótimo! 💙 Para entrar na lista de espera, me conta em *uma única mensagem*:\n" +
  "• nome e idade da criança;\n" +
  "• qual terapia ou avaliação você procura.";

export const IASEP_WAITLIST_DONE_REPLY =
  "Pronto! ✅ Você está na *lista de espera do IASEP*. " +
  `A recepção chama por aqui, na ordem de chegada, a partir de *${IASEP_AGENDA_RESUMES_LABEL}*. 💙`;

const OPT_IN_WORDS = new Set(["1", "um", "sim", "quero", "quero sim", "sim quero", "lista", "quero entrar", "pode ser"]);

/** A resposta ao aviso é "quero entrar na lista"? Aceita 1 e o texto do aviso antigo. */
export function isWaitlistOptIn(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  if (OPT_IN_WORDS.has(normalized)) return true;
  return /\blista( de)? espera\b/.test(normalized);
}

export type IasepWaitlistStep = "ask" | "register" | null;

/**
 * Próximo passo da lista de espera a partir da última mensagem do bot.
 * Fora dessas duas situações devolve null e a conversa segue como antes.
 */
export function decideIasepWaitlistStep(lastBotIntent: string | null, body: string): IasepWaitlistStep {
  if (lastBotIntent === IASEP_NOTICE_INTENT) return isWaitlistOptIn(body) ? "ask" : null;
  if (lastBotIntent === IASEP_WAITLIST_ASK_INTENT) {
    if (!normalize(body)) return null;
    // "1" de novo (ou "sim") não traz os dados: pede outra vez em vez de gravar "1".
    return OPT_IN_WORDS.has(normalize(body)) ? "ask" : "register";
  }
  return null;
}
