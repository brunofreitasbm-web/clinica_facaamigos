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

/** Nota 1 a 5 a partir de um toque de botão ou de texto ("5", "nota 4"); null se não for nota. */
export function parseNpsScore(body: string, buttonPayload?: string | null): number | null {
  if (buttonPayload && NPS_BUTTON_SCORES[buttonPayload] != null) return NPS_BUTTON_SCORES[buttonPayload];
  const m = body.trim().toLowerCase().match(/^(?:nota\s*)?([1-5])(?:\s*(?:estrelas?|pontos?))?[.!]?$/);
  return m ? Number(m[1]) : null;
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
  equipe: "Obrigado! Agora, a *equipe*: como você avalia o atendimento dos profissionais?",
  comentarioNegativo:
    "Sentimos muito que algo não foi bom. 💙 Quer contar o que aconteceu? A supervisão lê tudo com atenção e pode entrar em contato. Se preferir, responda PULAR.",
  comentarioPositivo: "Que bom saber disso! 💙 Quer contar mais alguma coisa? Pode escrever aqui ou responder PULAR.",
  invalida: "Não entendi. Toque em um botão ou responda com um número de 1 a 5.",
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
