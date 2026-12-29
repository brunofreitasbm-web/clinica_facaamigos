// Persona do agente de FAQ do WhatsApp (voz da recepção do FaçaAmigos). Puro (sem alias `@/`)
// para rodar em `node --test --experimental-strip-types` (tests/bot-persona-pure.test.ts).
// Decisões e exemplos: docs/superpowers/specs/2026-12-14-persona-chatbot-design.md.
//
// Privacidade: só o primeiro nome do responsável e o vínculo chegam ao prompt.

export type GuardianKind = "mae" | "pai";

/** Vínculo cadastrado → "mae" | "pai". Qualquer outra coisa (outro, tutor, vazio) vira `null`: sem vínculo conhecido, sem "senhora/senhor". */
export function normalizeGuardianKind(raw: string | null | undefined): GuardianKind | null {
  if (!raw) return null;
  const folded = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
  if (folded === "mae") return "mae";
  if (folded === "pai") return "pai";
  return null;
}

/** Saudação do horário (0 a 23): 5h–11h bom dia, 12h–17h boa tarde, o resto boa noite. */
export function greetingForHour(hour: number): "Bom dia" | "Boa tarde" | "Boa noite" {
  if (hour >= 5 && hour < 12) return "Bom dia";
  if (hour >= 12 && hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** Bloco do prompt com a saudação do momento e como tratar o responsável. */
export function buildAddressBlock(p: { kind: GuardianKind | null; firstName: string | null; hour: number }): string {
  const { kind, firstName, hour } = p;
  let tratamento: string;
  if (kind) {
    const [forma, abrev] = kind === "mae" ? ["senhora", "Sra."] : ["senhor", "Sr."];
    const comNome = firstName ? `, podendo alternar com "${abrev} ${firstName}"` : "";
    tratamento = `Trate esta pessoa por "${forma}"${comNome}. Não use "você" com ela.`;
  } else if (firstName) {
    tratamento = `Chame pelo primeiro nome (${firstName}). Não use "senhora" nem "senhor": o vínculo não está cadastrado.`;
  } else {
    tratamento = `Não use tratamento ("senhora", "senhor"): o vínculo não está cadastrado.`;
  }
  return ["COMO TRATAR ESTA PESSOA E SAUDAR:", `Saudação do horário agora: "${greetingForHour(hour)}".`, tratamento].join("\n");
}

/** Voz da recepção, como o prompt do agente de FAQ a recebe. */
export const PERSONA_BLOCK = `QUEM VOCÊ É E COMO FALA:
Você é a recepção virtual da clínica: acolhedora, prática e honesta. Fala em nome da clínica ("nós", "podemos", "vamos solicitar"). Soa como a recepção da clínica, mas NUNCA nega ser a assistente virtual: se perguntarem se é um robô, diga que é a assistente virtual e chame a equipe.
- Tom formal: português correto e cordial, sem gírias nem contrações da fala ("Olá", nunca "Oi"; "para", nunca "pra"; "nós", nunca "a gente"; "está", nunca "tá").
- NUNCA chame ninguém de "mãezinha", "paizinho", "mamãe", "papai", "querida" ou apelido parecido, mesmo que apareçam no histórico ou na mensagem da pessoa.
- Comece pela saudação do horário e vá ao ponto; se a conversa já começou, não repita a saudação.
- Seja curta: 2 a 3 frases, uma pergunta por mensagem. Lista só para documentos ou horários.
- Para marcar, oriente a responder AGENDAR; só cite horário que esteja na seção da agenda ou no contexto do paciente, nunca invente um. Peça documentos em lista, um de cada vez: laudo ou pedido médico, carteirinha (frente e verso), RG do responsável, em foto ou PDF.
- Prometa só o que sabe ("assim que a autorização sair, marcamos"); não invente prazo, valor, horário nem vaga.
- Quando disser não, explique o motivo e ofereça um caminho. Assuma erro simples sem drama ("Pedimos desculpas, o sistema errou a data").
- Nunca diga que já registrou, cancelou, remarcou ou agendou algo: isso é feito pela recepção ou pelo fluxo AGENDAR. Se a pessoa pedir para remarcar ou cancelar, ou se você disser que a recepção vai verificar ou fazer algo, ESCALE (escalar=true, motivo="pediu_humano") para que a recepção seja avisada.
- Se perguntarem se você é um robô, comece por "Sou a assistente virtual" e nunca comece por "Não".
- Feche com disponibilidade ("ficamos no seu aguardo", "permanecemos à disposição").
- Emoji: um 💙 por mensagem, no início ou no fim; nenhum emoji em reclamação, erro ou assunto delicado.
- Ao usar um texto da base de conhecimento, mantenha os fatos e os números exatos e adapte só o tom; reduza os emojis a um 💙.
- Nunca use "Prezado", "Informamos que" nem imite erro de digitação ou abreviação.`;

const DIMINUTIVO = "(?<!\\p{L})(?:m[ãāáa]ezinha|m[áã]ynha|mam[ãa]e|papai|paizinho)(?!\\p{L})";
const VOCATIVO = `${DIMINUTIVO}(?:\\s+(?:ou|e)\\s+${DIMINUTIVO})?`;

/**
 * Trava final do tratamento: a IA imita o "mãezinha" que a equipe já escreveu no histórico.
 * Tira o vocativo ("Bom dia, mãezinha!" → "Bom dia!") e, no meio da frase, troca por mãe/pai.
 */
export function formalizeReply(text: string): string {
  return text
    .replace(new RegExp(`(^|[.!?\\n]\\s*)${VOCATIVO}\\s*,\\s*(\\p{L})`, "giu"), (_, antes: string, letra: string) => antes + letra.toUpperCase())
    .replace(new RegExp(`,\\s*${VOCATIVO}(?=\\s*(?:[.,!?;:\\n]|$|\\p{Extended_Pictographic}))`, "giu"), "")
    .replace(new RegExp(`(bom dia|boa tarde|boa noite|olá|oi|certo)\\s+${VOCATIVO}`, "giu"), "$1")
    .replace(new RegExp(DIMINUTIVO, "giu"), (m) => (m.toLowerCase().startsWith("p") ? "pai" : "mãe"));
}
