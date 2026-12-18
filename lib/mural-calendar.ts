// lib/mural-calendar.ts
// Calendário sugerido de 12 publicações semanais do mural da família (seção 5 do
// desenho). Textos dirigidos ao responsável, curtos, sem preço, telefone,
// aniversário nem promessa de resultado. {{responsavel}} vira "família" no post.
// Pendências de revisão antes de ir ao ar: a semana 7 deve passar pelo
// responsável técnico; a semana 10 só faz sentido com o cupom do Wi-Fi ativo.

export type SuggestedBroadcast = { week: number; title: string; body: string };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const SUGGESTED_BROADCASTS: readonly SuggestedBroadcast[] = [
  {
    week: 1,
    title: "Boas-vindas: este é o seu mural",
    body: "Oi, {{responsavel}}! Este é o mural da família. Aqui a equipe deixa recados e novidades sobre o atendimento. Toda terça você encontra algo novo por aqui. Dê uma olhada no menu: dá para falar com a gente, avisar uma falta e ver seus documentos.",
  },
  {
    week: 2,
    title: "Foto da criança no mural da recepção",
    body: "{{responsavel}}, que tal colocar a fotinho do seu filho ou da sua filha no nosso mural da recepção? Leva menos de um minuto: é só tocar em \"Enviar foto agora\" na primeira tela. Escolha uma foto com o rosto bem visível e boa luz.",
  },
  {
    week: 3,
    title: "Avise uma falta em segundos",
    body: "Precisou faltar? Avise aqui, sem ligar nem escrever em vários lugares. Toque em \"Avisar ausência\", escolha o dia e pronto: a equipe já vê o aviso e cuida do resto. Quanto antes você avisa, mais fácil fica para todo mundo.",
  },
  {
    week: 4,
    title: "Quer trocar o horário?",
    body: "Se o horário não está funcionando, você pode pedir a troca aqui mesmo, no portal. Toque em \"Pedir outro horário\", diga o que precisa e a recepção responde com as opções disponíveis. Sem fila no telefone.",
  },
  {
    week: 5,
    title: "Por que o mural é o nosso canal oficial",
    body: "{{responsavel}}, uma dica importante: pelo portal a sua mensagem fica ligada ao cadastro do seu filho ou da sua filha e chega direto a quem precisa saber. Assim nada se perde em conversa antiga e você não repete a história toda. Por isso este é o nosso caminho oficial e mais rápido. Escreva para a equipe pelo campo de mensagem aqui no portal.",
  },
  {
    week: 6,
    title: "Envie o documento sem sair de casa",
    body: "Precisa mandar uma guia, um laudo ou outro documento? Anexe direto no portal, em \"Enviar documento\". Fica guardado no cadastro certo, sem precisar mandar foto por WhatsApp e esperar alguém salvar.",
  },
  {
    week: 7,
    title: "Como ajudar no dia do atendimento",
    body: "Algumas coisas simples ajudam o atendimento: chegar uns minutos antes, deixar a criança descansada e avisar a equipe se algo mudou em casa ou na escola. Aconteceu algo importante esta semana? Conte para a equipe pelo portal antes da sessão.",
  },
  {
    week: 8,
    title: "Privacidade e fotos: você escolhe",
    body: "Sua família decide como as imagens do seu filho ou da sua filha são usadas. Em \"Privacidade\" você liga ou desliga o uso de imagem quando quiser, e a equipe respeita a sua escolha. Passe lá e confira se está do jeito que você prefere.",
  },
  {
    week: 9,
    title: "Quem cuida de você na recepção",
    body: "Por trás de cada aviso aqui no portal tem gente de verdade. A equipe da recepção organiza horários, documentos e recados para que o seu dia seja mais leve. Tem uma dúvida ou uma sugestão? Escreva para a gente por aqui, a mensagem chega direto.",
  },
  {
    week: 10,
    title: "Seu cupom do Wi-Fi na recepção",
    body: "Esperar também precisa ser confortável. Se você ainda não pegou, o cupom do Wi-Fi está na primeira tela do portal, em \"Seu cupom do Wi-Fi\". Toque em \"Pegar meu cupom\" e use na recepção.",
  },
  {
    week: 11,
    title: "Conta pra gente como foi",
    body: "{{responsavel}}, a sua opinião vale muito para nós. Tem um minutinho para contar como está sendo a experiência da sua família? É só tocar em \"Avaliar\" no portal. A equipe lê cada resposta.",
  },
  {
    week: 12,
    title: "Conhece uma família que precisa disso?",
    body: "Se você conhece uma família que está procurando apoio para o desenvolvimento do filho, pode indicar o FaçaAmigos. O primeiro passo é o mapeamento gratuito, feito com muito cuidado e acolhimento. Quem quiser conversar com a gente é só pedir pelo nosso contato oficial.",
  },
];

export type SuggestedPoll = { week: number; title: string; body: string; options: readonly string[] };

/**
 * Enquetes de comunidade (além dos 12 recados): quinta às 10h das semanas 3, 7 e 11,
 * para a família receber no máximo duas publicações por semana. Temas e opções são
 * proposta e o gestor pode pausar ou trocar antes de irem ao ar.
 */
export const SUGGESTED_POLLS: readonly SuggestedPoll[] = [
  {
    week: 3,
    title: "Enquete: horário da roda de conversa",
    body: "Estamos pensando em uma roda de conversa entre pais e mães aqui na clínica. Qual horário seria melhor para a sua família? Toque na opção abaixo, leva um segundo.",
    options: ["Sábado de manhã", "Dia útil, no fim da tarde", "Dia útil, na hora do almoço", "Prefiro um encontro online"],
  },
  {
    week: 7,
    title: "Enquete: tema da oficina para famílias",
    body: "Sobre qual assunto você gostaria de uma oficina para as famílias? Escolha o tema que mais ajudaria o seu dia a dia.",
    options: ["Rotina e sono", "Comunicação em casa", "Comportamento e limites", "Escola e inclusão"],
  },
  {
    week: 11,
    title: "Enquete: encontro de famílias",
    body: "Você participaria de um encontro de famílias aqui na clínica, para conversar e trocar experiências com outros pais e mães?",
    options: ["Sim, com certeza", "Talvez, depende do dia", "Prefiro online", "Não por enquanto"],
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;

export type ScheduledSuggestion = {
  title: string;
  body: string;
  scheduled_for: string;
  poll_options: string[] | null;
};

/**
 * O calendário inteiro com data: os 12 recados, um por semana a partir de `start`
 * (terça às 10h de Belém), e as 3 enquetes nas quintas das semanas 3, 7 e 11.
 * Ordenado por data.
 */
export function scheduleSuggestedBroadcasts(start: Date): ScheduledSuggestion[] {
  const recados: ScheduledSuggestion[] = SUGGESTED_BROADCASTS.map((b, i) => ({
    title: b.title,
    body: b.body,
    scheduled_for: new Date(start.getTime() + i * WEEK_MS).toISOString(),
    poll_options: null,
  }));
  const polls: ScheduledSuggestion[] = SUGGESTED_POLLS.map((p) => ({
    title: p.title,
    body: p.body,
    scheduled_for: new Date(start.getTime() + (p.week - 1) * WEEK_MS + 2 * DAY_MS).toISOString(),
    poll_options: [...p.options],
  }));
  return [...recados, ...polls].sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}
