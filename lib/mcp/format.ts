// Formatação das respostas do MCP. PURO (sem alias "@/"): roda em node --test.
import { normalizeSearchText } from "./text.ts";

export const CHARACTER_LIMIT = 25_000;
export const TZ = "America/Sao_Paulo";

const CORTE = "\n\n_(resposta cortada: refine o filtro para ver o restante)_";

/** Corta em fim de linha, nunca no meio de um item. */
export function limitText(text: string): string {
  if (text.length <= CHARACTER_LIMIT) return text;
  const cut = text.lastIndexOf("\n", CHARACTER_LIMIT - CORTE.length);
  return text.slice(0, cut > 0 ? cut : CHARACTER_LIMIT - CORTE.length) + CORTE;
}

export function textResult(text: string) {
  return { content: [{ type: "text" as const, text: limitText(text) }] };
}

export function errorResult(text: string) {
  return { isError: true as const, content: [{ type: "text" as const, text }] };
}

export function fmtDT(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Aceita "2026-12-15" ou timestamp ISO; mostra dd/mm/aaaa sem mudar o dia por fuso. */
export function fmtD(value: string | null | undefined): string {
  if (!value) return "—";
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(ymd ? `${value}T12:00:00Z` : value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", { timeZone: ymd ? "UTC" : TZ });
}

/** Data de hoje (aaaa-mm-dd) no fuso da clínica. */
export function todayYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(now);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Início do dia no fuso da clínica (Brasil sem horário de verão: UTC-3). */
export function dayStartIso(ymd: string): string {
  return `${ymd}T00:00:00-03:00`;
}

/** "3 dias e 4 h", "5 h 20 min", "20 min": legível para a pergunta "há quanto tempo?". */
export function waitLabel(fromIso: string | null | undefined, now: Date = new Date()): string {
  if (!fromIso) return "—";
  const ms = now.getTime() - new Date(fromIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  const d = Math.floor(h / 24);
  const rest = h % 24;
  return `${d} ${d === 1 ? "dia" : "dias"}${rest ? ` e ${rest} h` : ""}`;
}

export function daysSince(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (!iso) return null;
  const ms = now.getTime() - new Date(iso).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

/** "4 anos e 2 meses" a partir da data de nascimento (aaaa-mm-dd). */
export function ageLabel(birth: string | null | undefined, now: Date = new Date()): string {
  if (!birth) return "idade não informada";
  const b = new Date(`${birth}T12:00:00Z`);
  if (isNaN(b.getTime())) return "idade não informada";
  let months = (now.getUTCFullYear() - b.getUTCFullYear()) * 12 + (now.getUTCMonth() - b.getUTCMonth());
  if (now.getUTCDate() < b.getUTCDate()) months -= 1;
  months = Math.max(0, months);
  const years = Math.floor(months / 12);
  const m = months % 12;
  if (years === 0) return `${m} ${m === 1 ? "mês" : "meses"}`;
  return `${years} ${years === 1 ? "ano" : "anos"}${m ? ` e ${m} ${m === 1 ? "mês" : "meses"}` : ""}`;
}

export function fmtMoney(value: number | null | undefined): string {
  if (value == null) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Casa o nome digitado com o nome do cadastro: sem acento/caixa, todas as palavras presentes. */
export function nameMatches(fullName: string, query: string): boolean {
  const hay = normalizeSearchText(fullName);
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => hay.includes(w));
}

const APPOINTMENT_STATUS: Record<string, string> = {
  agendada: "agendada (a confirmar)",
  confirmada: "confirmada",
  realizada: "realizada",
  falta_familia: "falta da família",
  cancelada_familia: "cancelada pela família",
  cancelada_terapeuta: "cancelada pelo terapeuta",
  cancelada_clinica: "cancelada pela clínica",
  remarcada: "remarcada",
};
export const appointmentStatusLabel = (s: string) => APPOINTMENT_STATUS[s] ?? s.replaceAll("_", " ");

const PATIENT_STATUS: Record<string, string> = {
  interessado: "interessado",
  aguardando: "aguardando",
  avaliacao: "em avaliação",
  ativo: "ativo",
  alta: "alta",
  evadido: "evadido",
  arquivado: "arquivado",
};
export const patientStatusLabel = (s: string) => PATIENT_STATUS[s] ?? s.replaceAll("_", " ");

const STAGE_LABEL = {
  1: "1 de 5 — Interessado (ainda sem avaliação)",
  2: "2 de 5 — Avaliação agendada",
  3: "3 de 5 — Avaliação realizada",
  4: "4 de 5 — Plano autorizado / guia ativa",
  5: "5 de 5 — Em atendimento",
} as const;
export const stageLabel = (n: 1 | 2 | 3 | 4 | 5) => STAGE_LABEL[n];
