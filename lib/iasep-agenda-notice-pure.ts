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
  "Se quiser garantir seu lugar, responda *LISTA DE ESPERA* que a recepção anota seu interesse e retorna por aqui em horário comercial. 🧩";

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
