// lib/mural-broadcast-pure.ts
// Regras puras da programação do mural da família (sem banco, sem rede):
// texto do post, nome no e-mail, e-mail de aviso e a próxima terça às 10h.
// Desenho: docs/superpowers/specs/2026-12-18-programacao-mural-familia-design.md.
import { CLINIC_BRAND } from "./clinic-identity.ts";
import { renderBrandEmailHtml } from "./email.ts";

/** Belém não tem horário de verão: o deslocamento fixo de UTC-3 vale o ano todo. */
const BELEM_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const BROADCAST_EMAIL_SUBJECT = "Tem novidade no mural da família";

/**
 * O post do mural é por criança e dois responsáveis da mesma criança leem o
 * mesmo texto, então a variável vira "família" (o nome próprio só entra no e-mail).
 */
export function renderFeedBody(body: string): string {
  return body.split("{{responsavel}}").join("família");
}

/** Primeiro nome com inicial maiúscula; "família" quando não há nome. */
export function firstName(fullName: string | null | undefined): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first) return "família";
  return first.charAt(0).toLocaleUpperCase("pt-BR") + first.slice(1).toLocaleLowerCase("pt-BR");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * E-mail de aviso de publicação nova. Não reproduz o texto do recado: só leva
 * a família ao portal (privacidade, e o motivo para abrir é o próprio mural).
 */
export function buildBroadcastEmail(input: {
  guardianName: string | null;
  portalUrl: string;
}): { subject: string; html: string; text: string } {
  const name = firstName(input.guardianName);
  const greeting = name === "família" ? "Olá, família!" : `Olá, ${name}!`;
  const url = input.portalUrl;
  // ui-exempt-start: e-mail não lê variável CSS (hex exigido pelos clientes de e-mail)
  const html = renderBrandEmailHtml({
    title: escapeHtml(greeting),
    preheader: "Tem novidade para você no mural da família.",
    contentHtml: `<p style="margin:0 0 12px;">A equipe do ${escapeHtml(CLINIC_BRAND)} deixou uma novidade para você no mural da família.</p><p style="margin:0;font-size:13px;color:#5a636e;">Você recebe este aviso porque tem acesso ao portal da família.</p>`,
    actionButton: { text: "Abrir o mural", url: escapeHtml(url) },
  });
  // ui-exempt-end
  const text = `${greeting}\n\nA equipe do ${CLINIC_BRAND} deixou uma novidade para você no mural da família.\n\nAbrir o mural: ${url}\n\nVocê recebe este aviso porque tem acesso ao portal da família.`;
  return { subject: BROADCAST_EMAIL_SUBJECT, html, text };
}

/** Próxima terça às 10h de Belém, sempre depois de `from` (10h em ponto já conta como passada). */
export function nextTuesdayAt10(from: Date): Date {
  const local = new Date(from.getTime() - BELEM_OFFSET_MS); // lê os getters UTC como horário de Belém
  const daysAhead = (2 - local.getUTCDay() + 7) % 7;
  let candidate = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysAhead, 10, 0, 0);
  if (candidate <= local.getTime()) candidate += 7 * DAY_MS;
  return new Date(candidate + BELEM_OFFSET_MS);
}
