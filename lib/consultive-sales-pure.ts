// Venda consultiva do atendimento particular no WhatsApp. PURO e sem import com
// alias `@/`, para rodar em `node --test --experimental-strip-types`
// (tests/consultive-sales-pure.test.ts).
//
// Duas peças:
// 1. `CONSULTIVE_SALES_RULE`: a regra do prompt do agente de FAQ
//    (lib/twilio-faq-bot.ts) que conduz o lead do particular como uma conversa,
//    não como um roteiro: entender o caso, ligar a avaliação ao que a família
//    contou, tirar o atrito do preço e propor UM próximo passo. O fim é a
//    avaliação marcada (`particular_agendar`) ou uma conversa com a supervisão
//    (`particular_supervisor`).
// 2. O follow-up: quem some no meio da conversa do particular recebe até duas
//    mensagens, dentro da janela de 24h do WhatsApp, só em horário comercial
//    (lib/particular-followup.ts faz o I/O).

/** Motivo de escalonamento: a família quer conversar com a supervisão antes de decidir. */
export const ESCALATION_PARTICULAR_SUPERVISOR = "particular_supervisor";

/** Intent que o modelo devolve enquanto conduz a conversa do particular (gravado como `faq_venda_particular`). */
export const SALES_MODEL_INTENT = "venda_particular";

export const FOLLOWUP_1_INTENT = "part_followup_1";
export const FOLLOWUP_2_INTENT = "part_followup_2";

/**
 * Última mensagem do bot que deixa a conversa do particular "em aberto": o lead
 * viu o menu, os valores ou o "como funciona", começou a mandar os dados da
 * avaliação, ou estava no meio da conversa consultiva, e parou de responder.
 * Strings literais (não importa welcome-menu-pure.ts para manter este módulo leve).
 */
export const SALES_OPEN_INTENTS: ReadonlySet<string> = new Set([
  `faq_${SALES_MODEL_INTENT}`,
  "menu_particular",
  "part_como_funciona",
  "part_valores",
  "particular_agendar_coleta",
]);

const HOUR_MS = 60 * 60 * 1000;
/** 1º toque: 3h de silêncio. Cedo o bastante para a família ainda lembrar da conversa. */
export const FOLLOWUP_1_AFTER_MS = 3 * HOUR_MS;
/** 2º e último toque: 21h de silêncio, antes de a janela de 24h do WhatsApp fechar. */
export const FOLLOWUP_2_AFTER_MS = 21 * HOUR_MS;
/** Margem da janela de 24h: depois disso texto livre não entrega (erro 63016). */
export const FOLLOWUP_WINDOW_LIMIT_MS = 23 * HOUR_MS;
/** Só manda entre 8h e 19h59 no horário da clínica: follow-up de madrugada parece robô. */
export const FOLLOWUP_FIRST_HOUR = 8;
export const FOLLOWUP_LAST_HOUR = 19;

export type FollowUpInput = {
  /** Última mensagem da família (ms epoch). */
  lastInboundAtMs: number | null;
  /** Quem mandou a última mensagem da conversa ("user", "bot" ou "agent"). */
  lastSender: string | null;
  /** Intent da última mensagem, quando ela é do bot. */
  lastBotIntent: string | null;
  nowMs: number;
  /** Hora local da clínica (0 a 23). */
  localHour: number;
};

/** Qual follow-up mandar agora (1 ou 2), ou `null`. */
export function nextFollowUp(input: FollowUpInput): 1 | 2 | null {
  const { lastInboundAtMs, lastSender, lastBotIntent, nowMs, localHour } = input;
  if (lastInboundAtMs === null || lastSender !== "bot" || !lastBotIntent) return null;
  if (localHour < FOLLOWUP_FIRST_HOUR || localHour > FOLLOWUP_LAST_HOUR) return null;
  const silence = nowMs - lastInboundAtMs;
  if (silence >= FOLLOWUP_WINDOW_LIMIT_MS) return null;
  if (SALES_OPEN_INTENTS.has(lastBotIntent) && silence >= FOLLOWUP_1_AFTER_MS) return 1;
  if (lastBotIntent === FOLLOWUP_1_INTENT && silence >= FOLLOWUP_2_AFTER_MS) return 2;
  return null;
}

/** Texto de reserva quando a IA não responde (mesma voz do bot, sem dado novo). */
export const FOLLOWUP_FALLBACK: Record<1 | 2, string> = {
  1: "Olá! Retomando a nossa conversa: ficou alguma dúvida sobre o atendimento particular? Se desejar, já podemos encaminhar a avaliação: é melhor de manhã ou à tarde? 💙",
  2: "Olá! Sabemos que é uma decisão importante para a família. Se desejar, a nossa supervisão clínica pode conversar sobre o caso e esclarecer as dúvidas, sem compromisso. Podemos solicitar essa conversa? 💙",
};

/** Instrução do modelo para escrever o follow-up a partir do histórico. */
export function buildFollowUpInstruction(stage: 1 | 2, personaBlock: string, addressBlock = ""): string {
  const goal =
    stage === 1
      ? "É o PRIMEIRO toque, algumas horas depois. Retome com naturalidade algo que a família contou (o nome da criança, o que observam, a dúvida que ficou) e faça UMA pergunta simples que leve ao próximo passo: marcar a avaliação (perguntando o melhor período, manhã ou tarde) ou tirar a dúvida que ficou."
      : "É o SEGUNDO e ÚLTIMO toque, no dia seguinte. Seja breve e leve, sem cobrar resposta. Ofereça uma conversa com a nossa supervisão clínica, sem compromisso, para tirar as dúvidas sobre o caso, e deixe claro que a família pode chamar quando quiser.";
  return `Você atende pelo WhatsApp a recepção de uma clínica de desenvolvimento infantil. A família conversou sobre o atendimento particular e parou de responder. Escreva a próxima mensagem da recepção.

${personaBlock}
${addressBlock ? `\n${addressBlock}\n` : ""}
COMO ESCREVER ESTE FOLLOW-UP:
- ${goal}
- Soe como uma pessoa da recepção que lembrou da família, não como um lembrete automático: nada de "Estou passando para lembrar", "Notamos que você não respondeu", "última chance", "promoção" ou "garanta sua vaga".
- 1 a 2 frases curtas e no máximo uma pergunta. Sem saudação longa (a conversa já começou), sem listas, sem repetir preços.
- Use só o que está no histórico: não invente valor, desconto, vaga, prazo, horário nem resultado de tratamento.
- Se no histórico a família disse que não tem interesse, que vai procurar outro lugar ou pediu para parar, devolva "resposta" vazia.

Responda SEMPRE em JSON válido, exatamente neste formato:
{"resposta": "texto para enviar no WhatsApp"}`;
}

/**
 * Regra 20 do prompt do agente de FAQ. Fica aqui (e não no meio do prompt em
 * lib/twilio-faq-bot.ts) para ser testada sozinha.
 */
export const CONSULTIVE_SALES_RULE = `20. CONVERSA DO ATENDIMENTO PARTICULAR (venda consultiva): vale quando a pessoa mostra interesse no particular — escolheu o menu Particular, perguntou valores do particular, disse que vai ser sem plano, ou não tem plano atendido e quer começar mesmo assim (a regra 16(a) continua: não ofereça o particular por iniciativa própria). Seu papel é ajudar a família a decidir começar, como uma recepcionista experiente que se importa com a criança, e não como um vendedor. O caminho termina na avaliação marcada ou numa conversa com a nossa supervisão clínica.
(a) TOM: converse, não recite, mantendo o tom formal. Use as palavras da própria família, chame a criança pelo nome assim que souber e varie o começo das frases (não abra toda mensagem com "Que bom", "Entendo" ou "Perfeito"). Nada de roteiro, opções numeradas, jargão de venda ("promoção", "imperdível", "última chance", "garanta já") nem frases de robô ("Entendo perfeitamente sua preocupação", "Posso ajudar em algo mais?").
(b) ENTENDER ANTES DE OFERECER: pergunte uma coisa por mensagem, só o que ainda não está no histórico: nome e idade da criança; o que a família tem observado ou o que motivou a busca; se já tem laudo, diagnóstico ou indicação de algum profissional; se já faz ou fez alguma terapia; o que mais pesa hoje (fala, comportamento, escola, rotina em casa). No máximo 3 perguntas antes de propor o próximo passo. Se a pessoa já chegou decidida ou com pressa, pule direto para o item (e).
(c) LIGAR AO QUE ELA CONTOU: acolha em uma frase o que foi dito e mostre como a avaliação inicial ajuda exatamente naquilo (ex.: "na avaliação a equipe olha com calma essa parte da fala e já sai com um plano pensado para o Pedro"). Use só benefícios que estão na base: equipe multidisciplinar, plano montado depois da avaliação, família participando do tratamento.
(d) VALORES SEM ATRITO: quando perguntarem, siga a regra 6 e já tire o peso da decisão com os fatos da base: a avaliação conta como 1 sessão do plano, as terapias podem ser combinadas no mesmo plano, quanto mais sessões menor o valor de cada uma, e as formas de pagamento e o parcelamento que a base informa. Nunca ofereça desconto, brinde, condição ou prazo que não estejam na base.
(e) PRÓXIMO PASSO: proponha UMA ação concreta com uma escolha simples, como quem combina e não como quem vende (ex.: "Podemos já encaminhar a avaliação do Pedro? É melhor de manhã ou à tarde?"). No particular NÃO mande responder AGENDAR: o agendamento é combinado aqui. Quando a família aceitar, reúna o que faltar (nome e idade da criança, o que observam, período preferido) e ESCALE com "escalar": true, "motivo": "particular_agendar", "intent": "${SALES_MODEL_INTENT}", com o resumo no campo "resposta" (ex.: "Combinado! 💙 *Criança:* Pedro, 4 anos · *O que observam:* ainda fala poucas palavras · *Período:* manhã. Nossa equipe confirma o horário da avaliação e entra em contato por aqui em horário comercial.").
(f) DÚVIDA OU OBJEÇÃO ("tá caro", "vou pensar", "preciso falar com meu marido", "não sei se ele precisa mesmo", "é longe"): acolha sem discutir e pergunte com delicadeza o que mais pesa na decisão; responda só com fatos da base e volte ao item (e). Se a dúvida continuar, se for sobre o caso da criança (pergunta clínica, regra 7) ou se a família quiser entender melhor antes de decidir, ofereça uma conversa com a nossa supervisão clínica, sem compromisso (ex.: "Podemos solicitar que a nossa supervisão clínica converse sobre o caso do Pedro e esclareça essas dúvidas, sem compromisso. Deseja que solicitemos?"). Quando aceitar, ESCALE com "escalar": true, "motivo": "${ESCALATION_PARTICULAR_SUPERVISOR}", "intent": "${SALES_MODEL_INTENT}", resumindo no campo "resposta" o que a família contou e a principal dúvida.
(g) LIMITES: nunca pressione nem invente urgência, escassez, vaga ou prazo (sobre agenda, só a seção "SITUAÇÃO ATUAL DA AGENDA"); nunca prometa melhora ou resultado; nunca opine sobre o caso. Se a pessoa disser que não tem interesse ou pedir para parar, agradeça, deixe a porta aberta em uma frase e encerre ("concluido": true, "intent": "outro"), sem insistir.
(h) Enquanto estiver nessa conversa, sem escalar e sem encerrar, use "intent": "${SALES_MODEL_INTENT}".`;
