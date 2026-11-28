// lib/evaluation-confirmation-pure.ts
// Mensagem única de confirmação da 1ª avaliação (já inclui as orientações do dia).
// Puro e sem import com alias `@/` para rodar em
// `node --test --experimental-strip-types` (tests/evaluation-confirmation-pure.test.ts).
// O texto do template aprovado na Meta (scripts/create-eval-offer-template.ts,
// CONFIRM_BODY) precisa ser idêntico a este, com {{1}} = responsável, {{2}} = criança,
// {{3}} = data curta. Nenhuma mensagem cita o nome do profissional.

import { CLINIC_NAME as BRAND_LINE } from "./clinic-identity.ts";
import { WEEKDAY_SHORT_LOWER_SUN_FIRST as WEEKDAYS } from "./weekday-labels.ts";

/** "2026-10-30" + "14:30" → "sex, 30/10 às 14h30". Sem Date local: independe do fuso do servidor. */
export function formatEvaluationDateShort(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  const [hh, mm] = time.split(":");
  return `${weekday}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")} às ${hh}h${mm}`;
}

export function buildEvaluationConfirmationMessage(params: {
  guardianFirstName: string;
  patientName: string;
  formattedDate: string;
}): string {
  return (
    `Olá, ${params.guardianFirstName}! 💙\n\n` +
    "✅ Agendamento confirmado!\n" +
    `A 1ª avaliação de ${params.patientName} será em ${params.formattedDate}.\n\n` +
    "⏰ Chegue 15 minutos antes.\n" +
    "📂 Traga documento com foto e laudos, exames ou relatórios anteriores.\n\n" +
    BRAND_LINE
  );
}

/** Remarcação: não usa o template de confirmação (diria "confirmado" sem avisar que a data mudou). */
export function buildEvaluationRescheduleMessage(params: {
  guardianFirstName: string;
  patientName: string;
  formattedDate: string;
}): string {
  return (
    `Olá, ${params.guardianFirstName}! 💙\n\n` +
    "🔄 A data da avaliação foi alterada.\n" +
    `A 1ª avaliação de ${params.patientName} agora será em ${params.formattedDate}.\n\n` +
    "⏰ Chegue 15 minutos antes.\n" +
    "📂 Traga documento com foto e laudos, exames ou relatórios anteriores.\n\n" +
    BRAND_LINE
  );
}

/** Confirmação de sessão que já começou não faz sentido: o aviso sairia depois do horário. */
export function isEvaluationSessionPast(sessionStartUtc: Date, now: Date): boolean {
  return sessionStartUtc.getTime() <= now.getTime();
}

/**
 * Idempotência por agendamento + tipo de mensagem: já existe aviso outbound do
 * mesmo texto (confirmação ou remarcação) para esse agendamento, não falho?
 * Remarcação para outra data muda o texto, então não é bloqueada.
 */
export function isDuplicateEvaluationNotice(
  existing: ReadonlyArray<{ body: string | null; delivery_status: string | null }>,
  body: string,
): boolean {
  return existing.some((m) => m.body === body && m.delivery_status !== "failed");
}
