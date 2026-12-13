// Máquina de estados da pesquisa de espaço e equipe respondida pelo WhatsApp.
// Sem dependências (valem igual no servidor e nos testes).

export const NPS_BUTTON_SCORES: Record<string, number> = {
  nps_otimo: 5,
  nps_bom: 4,
  nps_melhorar: 2,
};

export type NpsReplyState = {
  scoreEspaco: number | null;
  scoreEquipe: number | null;
  commentRequestedAt: string | null;
  feedbackText: string | null;
  respondedAt: string | null;
};

export type NpsStep = "espaco" | "equipe" | "comentario" | "concluida";

/** Em que ponto da conversa a pesquisa está. */
export function npsStepOf(s: NpsReplyState): NpsStep {
  if (s.scoreEspaco == null) return "espaco";
  if (s.scoreEquipe == null) return "equipe";
  if (s.commentRequestedAt && !s.feedbackText) return "comentario";
  return "concluida";
}

// Respostas por palavra, só quando a mensagem inteira é a palavra ("Excelente", "bom"),
// para "bom dia" ou "ótimo, mas queria falar da guia" não virarem nota.
const WORD_SCORES: Record<string, number> = {
  pessimo: 1,
  pessima: 1,
  horrivel: 1,
  "muito ruim": 1,
  ruim: 2,
  fraco: 2,
  fraca: 2,
  "pode melhorar": 2,
  melhorar: 2,
  regular: 3,
  razoavel: 3,
  "mais ou menos": 3,
  bom: 4,
  boa: 4,
  "muito bom": 4,
  "muito boa": 4,
  otimo: 5,
  otima: 5,
  excelente: 5,
  perfeito: 5,
  perfeita: 5,
  maravilhoso: 5,
  maravilhosa: 5,
  "nota 10": 5,
};

function normalizeWord(body: string): string {
  return body
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[!.,;:?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nota 1 a 5 a partir de botão, número ("5", "nota 4") ou palavra ("Excelente"); null se não for nota. */
export function parseNpsScore(body: string, buttonPayload?: string | null): number | null {
  if (buttonPayload && NPS_BUTTON_SCORES[buttonPayload] != null) return NPS_BUTTON_SCORES[buttonPayload];
  const m = body.trim().toLowerCase().match(/^(?:nota\s*)?([1-5])(?:\s*(?:estrelas?|pontos?))?[.!]?$/);
  if (m) return Number(m[1]);
  const word = normalizeWord(body);
  return Object.hasOwn(WORD_SCORES, word) ? WORD_SCORES[word] : null;
}

/** Texto curto, sem pergunta: na etapa em que pedimos a nota, vale como tentativa de resposta. */
export function looksLikeScoreAttempt(body: string): boolean {
  const t = body.trim();
  return t.length > 0 && t.length <= 40 && !t.includes("?") && t.split(/\s+/).length <= 4;
}

export function isSkipComment(body: string): boolean {
  return /^pular[.!]?$/i.test(body.trim());
}

/** Comentário só vale dentro de 30 min do pedido. */
export const NPS_COMMENT_WINDOW_MS = 30 * 60 * 1000;

export function isCommentWindowOpen(commentRequestedAt: string | null, nowMs: number): boolean {
  if (!commentRequestedAt) return false;
  const t = Date.parse(commentRequestedAt);
  return Number.isFinite(t) && nowMs - t <= NPS_COMMENT_WINDOW_MS;
}

/** Média das duas notas, arredondada (guardada em `score` para as métricas atuais). */
export function averageScore(espaco: number, equipe: number): number {
  return Math.round((espaco + equipe) / 2);
}

/** Nota ≤ 3 em qualquer pergunta pede contato da supervisão. */
export function isDetractor(espaco: number, equipe: number): boolean {
  return espaco <= 3 || equipe <= 3;
}

export const NPS_MESSAGES = {
  equipe:
    "Obrigado! Agora, a *equipe*: como você avalia o atendimento dos profissionais?\n\n" +
    "Responda com um número de 1 a 5 (1 = muito ruim, 5 = excelente).",
  comentarioNegativo:
    "Sentimos muito que algo não foi bom. 💙 Quer contar o que aconteceu? A supervisão lê tudo com atenção e pode entrar em contato. Se preferir, responda PULAR.",
  comentarioPositivo: "Que bom saber disso! 💙 Quer contar mais alguma coisa? Pode escrever aqui ou responder PULAR.",
  invalida: "Não entendi. Responda com um número de 1 a 5 (1 = muito ruim, 5 = excelente) ou toque em um botão.",
} as const;

export function npsPortalLink(appUrl: string): string {
  return `${appUrl.replace(/\/$/, "")}/familia#mural`;
}

/** Pedido do comentário opcional; leva o link curto do portal para quem não responder. */
export function npsCommentRequest(detractor: boolean, appUrl: string): string {
  const base = detractor ? NPS_MESSAGES.comentarioNegativo : NPS_MESSAGES.comentarioPositivo;
  return `${base}\n\nVeja o portal da família: ${npsPortalLink(appUrl)}`;
}

export function npsFinalMessage(appUrl: string): string {
  return (
    "Obrigado por contar! 💙 Já anotamos. No *portal da família* você vê o *mural* com recados e novidades, " +
    "*envia documentos*, *fala direto com a supervisão* e acompanha a frequência e as orientações da equipe: " +
    npsPortalLink(appUrl)
  );
}
