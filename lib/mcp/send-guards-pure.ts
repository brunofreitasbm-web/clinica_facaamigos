// Guardas PURAS da ferramenta de envio do MCP (clinica_cobrar_documento_whatsapp): horário de atendimento,
// intervalo mínimo entre cobranças, opt-out, limite diário, escolha do responsável e montagem dos textos.
// Sem banco e sem rede: tudo recebe os dados já lidos, para testar com `node --test` (tests/mcp-send-guards.test.ts).
import { formatBusinessHours, type BusinessHourRow } from "@/lib/business-hours-pure";
import {
  DOCUMENTS_OPENER_KEY,
  buildDocumentsOpenerMessage,
  buildMissingDocumentMessage,
  documentsOpenerChildPhrase,
  findMissingDocumentTemplate,
  templateKeyFor,
} from "@/lib/document-request-templates";
import { normalizeBrLocalPhone } from "@/lib/phone";

export const DEFAULT_DAILY_CAP = 30;
export const DEFAULT_MIN_GAP_HOURS = 24;
/** Mesmo fuso padrão de `clinic_business_hours.timezone`. */
export const CLINIC_TZ = "America/Belem";

// ---------------------------------------------------------------------------
// Horário de atendimento
// ---------------------------------------------------------------------------

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Dia da semana (0 = domingo) e minutos desde 00:00 de `now` no fuso da clínica. */
export function localDayAndMinutes(now: Date, tz: string = CLINIC_TZ): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = Number(get("hour")) % 24; // algumas versões do ICU devolvem "24" à meia-noite
  return { day: WEEKDAY_INDEX[get("weekday")] ?? 0, minutes: hour * 60 + Number(get("minute")) };
}

function timeToMinutes(value: string): number {
  const [h = "0", m = "0"] = value.split(":");
  return Number(h) * 60 + Number(m);
}

/** true se `now` cai dentro de alguma faixa da grade. Grade vazia => false (falha fechada: horário não cadastrado). */
export function isWithinBusinessHours(rows: BusinessHourRow[], now: Date, tz: string = CLINIC_TZ): boolean {
  const { day, minutes } = localDayAndMinutes(now, tz);
  return rows.some((r) => r.day_of_week === day && minutes >= timeToMinutes(r.open_time) && minutes < timeToMinutes(r.close_time));
}

/** Mensagem de bloqueio fora do expediente, com a próxima ação. */
export function outsideHoursMessage(rows: BusinessHourRow[]): string {
  const grade = formatBusinessHours(rows);
  return grade
    ? `Fora do horário de atendimento (${grade}). Envio de mensagens às famílias só dentro do expediente: tente de novo no próximo horário de atendimento.`
    : "O horário de atendimento da clínica não está cadastrado, então o envio foi bloqueado por segurança. Peça ao gestor para cadastrar o horário no sistema.";
}

// ---------------------------------------------------------------------------
// Intervalo mínimo, limite diário e opt-out
// ---------------------------------------------------------------------------

/** Quanto falta (em ms) para poder cobrar de novo; 0 se já pode ou se nunca houve envio. */
export function cooldownRemainingMs(lastSentIso: string | null | undefined, nowMs: number, minGapHours: number = DEFAULT_MIN_GAP_HOURS): number {
  if (!lastSentIso) return 0;
  const last = Date.parse(lastSentIso);
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, last + minGapHours * 3_600_000 - nowMs);
}

/** "daqui a 5 h" / "daqui a 40 min" para a mensagem de bloqueio. */
export function formatRemaining(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  return `${Math.ceil(minutes / 60)} h`;
}

/** Teto diário: `MCP_SEND_DAILY_CAP` se for número inteiro positivo, senão 30. */
export function resolveDailyCap(raw: string | undefined | null, fallback: number = DEFAULT_DAILY_CAP): number {
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function dailyCapReached(sentToday: number, cap: number): boolean {
  return sentToday >= cap;
}

/**
 * Telefone está na lista de PARAR? Compara DDD + 8 últimos dígitos, ignorando o "9" opcional do celular
 * e o prefixo 55 — a lista guarda só dígitos e os cadastros antigos vêm em formatos variados.
 */
export function isPhoneOptedOut(phone: string, optedOut: readonly string[]): boolean {
  const key = normalizeBrLocalPhone(phone);
  if (!key) return false;
  return optedOut.some((p) => normalizeBrLocalPhone(p) === key);
}

// ---------------------------------------------------------------------------
// Responsável, modo de envio e textos
// ---------------------------------------------------------------------------

export type GuardianLite = { id: string; full_name: string; phone: string | null; is_financial: boolean | null };

/** Responsável que recebe a cobrança: financeiro com telefone primeiro, depois o primeiro com telefone. */
export function pickGuardian<T extends GuardianLite>(list: readonly T[]): T | null {
  const withPhone = list.filter((g) => (g.phone ?? "").replace(/\D/g, "").length >= 8);
  return withPhone.find((g) => g.is_financial) ?? withPhone[0] ?? null;
}

export type SendMode = { mode: "cobranca" } | { mode: "abertura"; contentSid: string } | { error: string };

/**
 * Janela de 24h aberta => texto livre da cobrança. Fechada => só o modelo de abertura (aprovado na Meta),
 * que pede para a família responder; sem esse modelo configurado, não envia nada.
 */
export function chooseSendMode(windowOpen: boolean, openerContentSid: string | undefined): SendMode {
  if (windowOpen) return { mode: "cobranca" };
  if (!openerContentSid) {
    return {
      error:
        "A conversa com a família está fora da janela de 24 h e o modelo de abertura não está configurado, então nada foi enviado. Peça à recepção para abrir a conversa pelo módulo de Atendimento.",
    };
  }
  return { mode: "abertura", contentSid: openerContentSid };
}

export type CobrancaMessage = { key: string; label: string; text: string; templateKey: string };

/** Texto da cobrança: mesma redação da recepção (buildMissingDocumentMessage). null se o documento não existe. */
export function buildCobrancaMessage(documentKey: string, patientName: string | null): CobrancaMessage | null {
  const template = findMissingDocumentTemplate(documentKey);
  if (!template) return null;
  return { key: template.key, label: template.label, text: buildMissingDocumentMessage(template, patientName), templateKey: templateKeyFor(template.key) };
}

export type AberturaMessage = { text: string; variables: Record<string, string>; templateKey: string };

/** Mensagem do modelo de abertura (a Meta entrega o modelo; o texto alimenta o histórico e a prévia). */
export function buildAberturaMessage(patientName: string | null): AberturaMessage {
  return {
    text: buildDocumentsOpenerMessage(patientName),
    variables: { "1": documentsOpenerChildPhrase(patientName) },
    templateKey: DOCUMENTS_OPENER_KEY,
  };
}
