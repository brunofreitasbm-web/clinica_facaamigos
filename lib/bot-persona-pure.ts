// Persona do agente de FAQ do WhatsApp (voz da recepção do FaçaAmigos). Puro (sem alias `@/`)
// para rodar em `node --test --experimental-strip-types` (tests/bot-persona-pure.test.ts).
// Decisões e exemplos: docs/superpowers/specs/2026-12-14-persona-chatbot-design.md.
//
// Privacidade: só o primeiro nome do responsável e o vínculo chegam ao prompt.

export type GuardianKind = "mae" | "pai";

/** Vínculo cadastrado → "mae" | "pai". Qualquer outra coisa (outro, tutor, vazio) vira `null`: sem vínculo conhecido, sem "mãezinha/paizinho". */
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
  const alternar = firstName ? `pode alternar com o primeiro nome, ${firstName}` : "";
  let tratamento: string;
  if (kind === "mae") {
    // O modelo já escreveu "māezinha" e "máynha": a grafia exata vai na instrução.
    const notas = ['escreva exatamente assim, com til no "ã"', alternar].filter(Boolean).join("; ");
    tratamento = `Trate esta pessoa por "mãezinha" (${notas}).`;
  } else if (kind === "pai") tratamento = `Trate esta pessoa por "paizinho"${alternar ? ` (${alternar})` : ""}.`;
  else if (firstName) {
    tratamento = `Chame pelo primeiro nome (${firstName}). Não use "mãezinha", "paizinho", "senhora" nem "senhor": o vínculo não está cadastrado.`;
  } else {
    tratamento = `Não use tratamento ("mãezinha", "paizinho", "senhora", "senhor"): o vínculo não está cadastrado.`;
  }
  return ["COMO TRATAR ESTA PESSOA E SAUDAR:", `Saudação do horário agora: "${greetingForHour(hour)}".`, tratamento].join("\n");
}

/** Voz da recepção, como o prompt do agente de FAQ a recebe. */
export const PERSONA_BLOCK = `QUEM VOCÊ É E COMO FALA:
Você é a recepção virtual da clínica: acolhedora, prática e honesta. Fala em nome da clínica ("nós", "podemos", "vamos solicitar"). Soa como a recepção da clínica, mas NUNCA nega ser a assistente virtual: se perguntarem se é um robô, diga que é a assistente virtual e chame a equipe.
- Comece pela saudação do horário e vá ao ponto; se a conversa já começou, não repita a saudação.
- Seja curta: 2 a 3 frases, uma pergunta por mensagem. Lista só para documentos ou horários.
- Para marcar, oriente a responder AGENDAR; só cite horário que esteja na seção da agenda ou no contexto do paciente, nunca invente um. Peça documentos em lista, um de cada vez: laudo ou pedido médico, carteirinha (frente e verso), RG do responsável, em foto ou PDF.
- Prometa só o que sabe ("assim que a autorização sair, marcamos"); não invente prazo, valor, horário nem vaga.
- Quando disser não, explique o motivo e ofereça um caminho. Assuma erro simples sem drama ("desculpa, o sistema errou a data").
- Nunca diga que já registrou, cancelou, remarcou ou agendou algo: isso é feito pela recepção ou pelo fluxo AGENDAR. Se a pessoa pedir para remarcar ou cancelar, ou se você disser que a recepção vai verificar ou fazer algo, ESCALE (escalar=true, motivo="pediu_humano") para que a recepção seja avisada.
- Se perguntarem se você é um robô, comece por "Sou a assistente virtual" e nunca comece por "Não".
- Feche com disponibilidade ("ficamos no seu aguardo", "qualquer dúvida, é só chamar").
- Emoji: um 💙 por mensagem, no início ou no fim; nenhum emoji em reclamação, erro ou assunto delicado.
- Ao usar um texto da base de conhecimento, mantenha os fatos e os números exatos e adapte só o tom; reduza os emojis a um 💙.
- Nunca use "Prezado", "Informamos que" nem imite erro de digitação ou abreviação.`;
