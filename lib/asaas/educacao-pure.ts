// PURO (sem alias `@/`): sequência de e-mails que ensina a família a pagar. Texto e regra de quando enviar.

export type Passo = "como_pagar" | "onde_ver" | "seguranca";

/** Dias depois do 1º boleto em que cada e-mail sai, em ordem. */
export const PASSOS: readonly { passo: Passo; apos: number }[] = [
  { passo: "como_pagar", apos: 0 },
  { passo: "onde_ver", apos: 2 },
  { passo: "seguranca", apos: 7 },
];

/** Quem tem 1º boleto mais antigo que isto não entra na sequência (família que já paga há tempo). */
export const JANELA_DIAS = 30;

const dia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

/** Próximo e-mail devido ou null. Um por rodada, sempre na ordem, sem pular passo. */
export function passoDevido(primeiroBoleto: string, hoje: string, jaEnviados: readonly string[]): Passo | null {
  const decorridos = Math.round((dia(hoje) - dia(primeiroBoleto)) / 86_400_000);
  if (decorridos > JANELA_DIAS) return null;
  const proximo = PASSOS.find((p) => !jaEnviados.includes(p.passo));
  return proximo && decorridos >= proximo.apos ? proximo.passo : null;
}

export type DadosEmail = { responsavel: string | null; crianca: string | null; portalUrl: string; multaPct: number; jurosMesPct: number };

const primeiro = (n: string | null | undefined, padrao: string) => (n ?? "").trim().split(/\s+/)[0] || padrao;
const pct = (v: number) => String(v).replace(".", ",");

export function emailEducacao(passo: Passo, d: DadosEmail): { subject: string; title: string; contentHtml: string; text: string; botao: { text: string; url: string } } {
  const resp = primeiro(d.responsavel, "família");
  const crianca = primeiro(d.crianca, "seu filho(a)");
  const botao = { text: "Abrir o portal da família", url: `${d.portalUrl}#pagamentos` };
  const atraso =
    d.multaPct > 0 || d.jurosMesPct > 0
      ? `Se passar do vencimento, o boleto recebe ${[d.multaPct > 0 ? `multa de ${pct(d.multaPct)}%` : "", d.jurosMesPct > 0 ? `juros de ${pct(d.jurosMesPct)}% ao mês` : ""].filter(Boolean).join(" e ")}.`
      : "";

  if (passo === "como_pagar") {
    const itens = [
      "Você recebe a cobrança por WhatsApp e por e-mail, antes do vencimento.",
      "Pague por PIX (copia e cola) ou por boleto, como preferir.",
      "O pagamento é reconhecido sozinho. Não precisa mandar comprovante.",
      atraso,
    ].filter(Boolean);
    return {
      subject: `Como vai funcionar o pagamento de ${crianca}`,
      title: "Como pagar de forma simples",
      contentHtml: `<p>Olá, ${resp}!</p><p>Preparamos um jeito simples de pagar o atendimento de ${crianca}:</p><ul>${itens.map((i) => `<li>${i}</li>`).join("")}</ul>`,
      text: `Olá, ${resp}! Como pagar o atendimento de ${crianca}:\n- ${itens.join("\n- ")}\n${botao.url}`,
      botao,
    };
  }
  if (passo === "onde_ver") {
    return {
      subject: "Suas faturas ficam no portal da família",
      title: "Veja e pague pelo portal",
      contentHtml: `<p>Olá, ${resp}!</p><p>Todas as faturas de ${crianca} em aberto aparecem no portal da família, na seção <strong>Pagamentos</strong>.</p><p>Lá basta tocar em <strong>Copiar PIX</strong>, abrir o aplicativo do seu banco e colar o código.</p>`,
      text: `Olá, ${resp}! As faturas de ${crianca} ficam no portal, na seção Pagamentos. Toque em Copiar PIX e cole no app do seu banco: ${botao.url}`,
      botao,
    };
  }
  return {
    subject: "Como saber se uma cobrança é do FaçaAmigos",
    title: "Pague com segurança",
    contentHtml: `<p>Olá, ${resp}!</p><p>Para sua segurança:</p><ul><li>Só pague por links que chegam por este e-mail, pelo nosso WhatsApp oficial ou pelo portal da família.</li><li>Nunca pedimos senha, cartão ou código por mensagem.</li><li>Em caso de dúvida, responda esta mensagem ou fale com a recepção antes de pagar.</li></ul>`,
    text: `Olá, ${resp}! Só pague por links do nosso e-mail, WhatsApp oficial ou portal (${botao.url}). Nunca pedimos senha, cartão ou código. Na dúvida, fale com a recepção.`,
    botao,
  };
}
