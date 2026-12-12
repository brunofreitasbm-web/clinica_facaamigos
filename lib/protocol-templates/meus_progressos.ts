import type { ProtocolTemplate, ProtocolTemplateDomain } from "./types";

type SubareaSpec = { prefix: string; domain: string; items: string[] };

export const MEUS_PROGRESSOS_AREAS = [
  "Habilidades Comunicativas",
  "Habilidades Sociais",
  "Habilidades Motoras",
  "Habilidades Funcionais",
  "Habilidades Cognitivas",
] as const;

export type MeusProgressosArea = (typeof MEUS_PROGRESSOS_AREAS)[number];

function buildArea(areaCode: string, area: MeusProgressosArea, specs: SubareaSpec[]): ProtocolTemplateDomain[] {
  return specs.map((s) => ({
    domain: s.domain,
    level: area,
    items: s.items.map((description, i) => ({
      code: `${areaCode}-${s.prefix}-${String(i + 1).padStart(2, "0")}`,
      description,
    })),
  }));
}

const COMUNICATIVAS = buildArea("COM", "Habilidades Comunicativas", [
  {
    prefix: "CV",
    domain: "Contato visual",
    items: [
      "A criança olha na direção de um adulto quando chamada pelo nome",
      "Quando chamada pelo nome, vira o rosto para outra pessoa por pelo menos 1 segundo",
      "Durante uma interação, vira o rosto em direção a outra pessoa por aproximadamente 3 segundos",
      "Olha em direção a outra pessoa que está com itens reforçadores à mostra",
      "Olha na direção de um par quando engajada em alguma brincadeira",
      "Olha na direção de outra pessoa à distância de 3 metros",
      "Olha na direção de outra pessoa à distância de 5 metros",
      "Olha na direção de um par, que está à distância de 5 metros, enquanto engajada em alguma brincadeira",
      "Olha na direção de mais de uma pessoa (duas pessoas chamam a criança alternadamente)",
      "Olha na direção de mais de uma pessoa alternadamente, quando engajada em alguma brincadeira",
    ],
  },
  {
    prefix: "CA",
    domain: "Comunicação alternativa",
    items: [
      "Estende a mão para pegar o que deseja",
      "Aponta para o que deseja, tocando o dedo no objeto",
      "Aponta a uma distância de aproximadamente 30 centímetros",
      "Aponta espontaneamente para mostrar algo ou fazer pedidos",
      "Faz gestos para se comunicar (aponta, \"sim\", \"não\", \"tchau\", senta, bebe)",
      "Consegue utilizar figuras/fotos para fazer pedidos",
      "Utiliza comunicação por figuras, selecionando corretamente a figura correspondente ao pedido (discriminação)",
      "Seleciona uma figura correta e a entrega para um adulto, que está a 5 metros de distância, para realizar um pedido",
      "Expressa verbos por meio das figuras (\"quero\", \"posso\", \"está doendo\")",
      "Expressa sentimentos por meio das figuras (\"sinto-me triste/alegre\")",
    ],
  },
  {
    prefix: "LE",
    domain: "Linguagem expressiva",
    items: [
      "Emite algum som com sentido comunicativo",
      "Emite sons direcionados quando quer alguma coisa",
      "Consegue imitar sons",
      "Emite 10 sons diferentes",
      "Pede por seus objetos e atividades favoritas",
      "Nomeia pessoas familiares",
      "Nomeia figuras",
      "Nomeia objetos",
      "Completa trechos de músicas conhecidas",
      "Faz perguntas e se envolve em conversas simples",
    ],
  },
  {
    prefix: "LR",
    domain: "Linguagem receptiva",
    items: [
      "Segue instruções de 1 passo",
      "Segue instruções de 2 passos",
      "Segue sequências de instruções de 3 passos",
      "Identifica partes do corpo humano",
      "Identifica pessoas familiares",
      "Identifica pelo menos 10 figuras do seu cotidiano",
      "Identifica pelo menos 10 objetos presentes no seu dia a dia",
      "Responde perguntas simples (\"O que você quer?\")",
      "Responde duas perguntas simples (\"Qual cor você quer e o que você quer beber?\")",
      "Responde perguntas complexas (\"Qual é o seu time?\", \"Qual é a sua cor preferida?\")",
    ],
  },
]);

const SOCIAIS = buildArea("SOC", "Habilidades Sociais", [
  {
    prefix: "RE",
    domain: "Resposta emocional",
    items: [
      "Identifica emoções básicas diante de figuras (alegria, medo, raiva e tristeza)",
      "Nomeia emoções básicas diante de figuras (alegria, medo, raiva e tristeza)",
      "Identifica emoções que uma outra pessoa está demonstrando",
      "Imita emoções que outra pessoa está demonstrando",
      "Nomeia suas próprias emoções (alegria, medo, raiva e tristeza)",
      "Determina a causa de emoções, diante cenas de desenhos animados",
      "Identifica a causa das suas emoções, após episódios que eliciaram essas respostas",
      "Consegue reconhecer dez diferentes emoções e associar às situações do cotidiano",
      "Diferencia a intensidade das emoções em: baixa, média e alta, a partir de exemplos da sua própria história de vida",
      "Apresenta resposta emocional e conduta esperada em intensidade adequada à situação",
    ],
  },
  {
    prefix: "IM",
    domain: "Imitação",
    items: [
      "Apresenta comportamento imitativo de movimentos motores (levantar, sentar, bater as mãos), mesmo que necessite de ajuda física e verbal",
      "Consegue imitar comportamentos simples com o uso de objetos, mesmo que com estímulo e assistência",
      "Imita movimentos fonoarticulatórios",
      "Imita comportamentos de coordenação motora grossa (pular, dançar, correr), sem ajuda",
      "Imita comportamentos simples (bater palmas e emitir sons isolados), sem necessidade de ajuda",
      "Consegue imitar 3 tarefas simples em sequência",
      "Aprende comportamentos básicos de autocuidado por observação (lavar as mãos e escovar os dentes)",
      "Aprende brincadeiras e esportes iniciais adequadamente (jogar bola na cesta)",
      "Imita comportamentos complexos de outra pessoa, relacionados a afazeres do dia a dia (dobrar e guardar a roupa no armário)",
      "Aprende novos comportamentos sem ser, especificamente, ensinada a fazê-los – por observação e imitação espontânea",
    ],
  },
  {
    prefix: "TO",
    domain: "Tolerância",
    items: [
      "Permanece sentada por pelo menos 1 minuto com reforçador",
      "Permanece sentada por pelo menos 3 minutos com reforçador",
      "Permanece sentada por pelo menos 10 minutos com reforçador",
      "Consegue aguardar pelo menos 30 segundos para receber algo que deseja",
      "Aguarda, sem resistência, por pelo menos 1 minuto por algo que está esperando que aconteça",
      "Aguarda sentada por pelo menos 3 minutos sem resistência, sem uso de reforçador",
      "Realiza as refeições sentada",
      "Consegue aguardar a sua vez na fila por pelo menos 5 minutos, sem comportamentos-problema",
      "Consegue participar efetivamente de brincadeira em grupo, aguardando sua vez",
      "Lida bem com derrotas e com o término das atividades prazerosas",
    ],
  },
  {
    prefix: "BR",
    domain: "Brincar",
    items: [
      "Engaja-se em brincadeiras corporais (cadê/achou, cócegas)",
      "Manuseia e brinca corretamente com brinquedos giratórios ou de movimento (pião, aramados)",
      "Brinca com jogos de encaixe simples",
      "Brinca com quebra-cabeças de até 4 peças",
      "Brinca cooperativamente, ajudando o par a completar a atividade",
      "Brinca alternando turnos (minha vez/sua vez)",
      "Usa os brinquedos do playground de forma correta",
      "Manuseia fantoches e bonecos",
      "Engaja-se em brincadeiras de casa, com criação de personagens",
      "Presta atenção em histórias contadas, mesmo que curtas e com uso de materiais concretos",
    ],
  },
]);

const MOTORAS = buildArea("MOT", "Habilidades Motoras", [
  {
    prefix: "MG",
    domain: "Motor global",
    items: [
      "Senta no chão sem o apoio das mãos",
      "Diante de uma cadeira tamanho adulto, puxa-a (ou sobe) e senta",
      "Sobe escadas sem ajuda física de um adulto",
      "Pega objetos no chão, inclinando o corpo sem se desequilibrar",
      "Desce escadas sem ajuda",
      "Pula com os dois pés juntos (no mesmo local)",
      "Impulsiona-se em um balanço com independência",
      "Pula de uma altura de 20 centímetros",
      "Dá cambalhota para frente",
      "Equilibra-se em um pé só, por 6 segundos",
    ],
  },
  {
    prefix: "MF",
    domain: "Motor fino",
    items: [
      "Coloca objetos pequenos dentro de um recipiente",
      "Forma uma bola com uma massa de modelar",
      "Usa preensão de pinça para pegar objetos",
      "Bate palmas",
      "Coloca 3 aros em uma pequena estaca",
      "Vira trincos e maçanetas para abrir portas",
      "Dobra um papel ao meio, mesmo que imitando um adulto",
      "Abre garrafas com tampa de rosca",
      "Consegue colocar 5 pregadores em um cordão",
      "Usando tesoura sem ponta, corta uma folha A4 ao meio",
    ],
  },
  {
    prefix: "IO",
    domain: "Interação com objetos",
    items: [
      "Vira páginas de um livro",
      "Puxa bonecos ou outro brinquedo ao andar",
      "Constrói uma torre com 4 blocos de montar",
      "Utilizando um martelo de brinquedo, prega 5 pinos em seus encaixes",
      "Monta um quebra-cabeça de 3 peças",
      "Pedala um triciclo por no mínimo 3 metros",
      "Utilizando um lápis, traça os pontilhados do desenho na folha",
      "Une três pedaços de massa de modelar",
      "Pedala um triciclo fazendo curvas",
      "Fecha garrafas com tampa de rosca",
    ],
  },
  {
    prefix: "IB",
    domain: "Interação com bola",
    items: [
      "Rola uma bola, imitando um adulto",
      "Pega a bola do chão e levanta com o uso das duas mãos",
      "Joga a bola com as duas mãos a uma distância de 2 metros do par",
      "Chuta uma bola grande que está imóvel a uma distância de 2 metros",
      "Chuta a bola quando ela está rolando devagar em sua direção",
      "Agarra a bola com ambas as mãos quando ela é jogada em sua direção",
      "Corre e brinca com a bola em movimento",
      "Chuta a bola firmemente e demonstrando domínio para a direção que deseja, a mais de 5 metros",
      "Arremessa uma bola em uma cesta, com ambas as mãos, a uma distância de 2 metros",
      "Chuta a bola na direção de um gol posicionado a uma distância de 7 metros",
    ],
  },
]);

const FUNCIONAIS = buildArea("FUN", "Habilidades Funcionais", [
  {
    prefix: "HP",
    domain: "Higiene pessoal",
    items: [
      "Escova os dentes, mesmo que com ajuda física",
      "Lava as mãos (somente com água) antes das refeições, com independência",
      "Usa sabonete de forma apropriada para lavar as mãos, sem necessidade de ajuda",
      "Escova os dentes, ainda necessitando de instruções e modelo",
      "Penteia os cabelos com independência",
      "Seca-se, após o banho, com independência",
      "Escova os dentes ao menos 3 vezes ao dia, sem necessidade de ajuda",
      "Realiza higiene íntima durante o banho, com independência",
      "Lava todas as partes do corpo durante o banho, com independência",
      "Toma banho sozinha, incluindo abrir/fechar o chuveiro, despir-se, passar sabão e xampu, enxaguar-se, secar-se e vestir suas roupas",
    ],
  },
  {
    prefix: "VE",
    domain: "Vestuário",
    items: [
      "Retira a calça sozinha",
      "Retira a camisa sem necessidade de ajuda",
      "Ajuda a colocar a calça, levantando os pés e puxando a roupa",
      "Ajuda a colocar a camisa, esticando os braços e puxando a roupa",
      "Coloca o sapato com independência",
      "Coloca a meia com independência",
      "Abotoa e desabotoa a camisa sem necessidade de ajuda",
      "Amarra o cadarço sem necessidade de ajuda",
      "Veste a parte inferior (calça, bermuda, saia) sozinha",
      "Veste a parte superior (camisa, camiseta, blusa) sem ajuda",
    ],
  },
  {
    prefix: "UB",
    domain: "Uso do banheiro",
    items: [
      "Demonstra incômodo ao fazer xixi/cocô na roupa/fralda",
      "Retira a roupa/fralda para fazer xixi/cocô",
      "Faz xixi no troninho quando colocada por um adulto",
      "Avisa ao adulto a necessidade de fazer xixi",
      "Não faz xixi na cama",
      "Faz cocô no troninho quando colocada por um adulto",
      "Avisa ao adulto sobre a necessidade de fazer cocô",
      "Tem a iniciativa de ir ao banheiro para fazer xixi e o realiza sozinha",
      "Tem a iniciativa de ir ao banheiro para fazer cocô e o realiza sozinha",
      "Faz xixi e cocô sozinha e depois realiza a higiene pessoal",
    ],
  },
  {
    prefix: "AL",
    domain: "Alimentação",
    items: [
      "Possui ao menos 10 diferentes alimentos em sua dieta",
      "Alimenta-se de sólidos, mesmo que apresente dieta extremamente limitada",
      "Realiza ao menos 1 refeição no dia, ainda que tenha variabilidade alimentar restrita",
      "Realiza ao menos 2 refeições por dia",
      "Realiza ao menos 4 refeições por dia, mesmo com forte preferência por alimentos específicos",
      "Come alimentos variados, mesmo que dê preferência a marcas específicas",
      "Aceita comidas que diferem em textura e cor das comidas usuais",
      "Aceita comidas de múltiplas cores e texturas",
      "Experimenta novos alimentos",
      "Apresenta dieta equilibrada e balanceada",
    ],
  },
]);

const COGNITIVAS = buildArea("COG", "Habilidades Cognitivas", [
  {
    prefix: "AC",
    domain: "Atenção conjunta",
    items: [
      "Olha para um objeto apresentado a 30 centímetros de distância",
      "Segue um ponto em deslocamento (ou objeto em movimento) a 30 centímetros de distância",
      "Mantém pelo menos alguns segundos de atenção nas brincadeiras propostas",
      "Demonstra interesse por um brinquedo/objeto em posse de outra pessoa",
      "Quando um par abandona a atividade/brincadeira, a criança convida-o para retornar, incluindo-o novamente",
      "Segue instruções simples durante brincadeiras",
      "Aguarda a resposta do falante, durante pelo menos 30 segundos, sem se dispersar",
      "Mostra ao par algo que viu, aconteceu ou fez",
      "Junta-se à outra pessoa por iniciativa própria",
      "Permanece engajada, sob instruções dadas a um grupo, durante 10 minutos",
    ],
  },
  {
    prefix: "CE",
    domain: "Comportamento exploratório",
    items: [
      "Deixa cair e apanha um objeto",
      "Descobre um objeto escondido sob um recipiente",
      "Vira as páginas de um livro para encontrar uma imagem nomeada",
      "Nota e solicita por um item que está faltando para prosseguir em um jogo ou brincadeira (por exemplo: o pirata do pula-pirata ou uma peça para encaixar)",
      "Abre recipientes fechados para ver o que há dentro (pode ser um presente)",
      "Brinca com uma caixa de areia por no mínimo 3 minutos",
      "Engaja-se em brincadeiras com tinta, usando os pés e as mãos",
      "Explora massinha de modelar por no mínimo 3 minutos",
      "Repete um movimento com um brinquedo de ação e reação",
      "Constrói algo com no mínimo 3 blocos de montar",
    ],
  },
  {
    prefix: "CB",
    domain: "Combinações",
    items: [
      "Emparelha figuras idênticas quando apresentados 3 pares de figuras, de forma aleatória",
      "Combina objetos semelhantes quando apresentados 3 pares de objetos, de forma aleatória",
      "Combina objetos a suas figuras correspondentes quando apresentadas 3 figuras e 3 objetos, de forma aleatória",
      "Emparelha objetos com a mesma textura (feltros, pelúcias, madeiras)",
      "Emparelha 3 cores",
      "Emparelha formas geométricas a suas respectivas figuras",
      "Combina objetos que se relacionam entre si",
      "Combina itens por categorias",
      "Combina palavras escritas a suas imagens correspondentes",
      "Identifica palavras simples escritas e ditadas por um adulto (discriminação auditiva)",
    ],
  },
  {
    prefix: "UL",
    domain: "Uso do lápis",
    items: [
      "Copia uma linha vertical ou horizontal, imitando um adulto",
      "Copia uma linha diagonal, imitando um adulto",
      "Desenha um círculo (imitando ou com um modelo à vista)",
      "Desenha um quadrado com o uso do lápis (imitando ou com um modelo à vista)",
      "Desenha um triângulo quando solicitado (imitando ou com um modelo à vista)",
      "Pinta um desenho com poucos detalhes, mesmo não respeitando os limites (margens) do desenho",
      "Desenha, copiando o que o adulto está desenhando, por no mínimo 3 minutos",
      "Pinta um desenho com poucos detalhes, respeitando seus limites (margens)",
      "Realiza desenhos simples e reconhecíveis, de forma que a criança indique que os desenhou (casa, pessoa, carro)",
      "Escreve o seu nome, imitando um adulto ou com um modelo à vista",
    ],
  },
]);

export const MEUS_PROGRESSOS_AUTHORS =
  "Fábio Coelho da Conceição, Márcia Elisia Coelho da Conceição e Anderson Antonio da Silva";

export const meusProgressosTemplate: ProtocolTemplate = {
  name: "meus_progressos",
  displayName: "Meus Progressos",
  version: "2.0",
  scale: {
    min: 0,
    max: 2,
    labels: { 0: "A", 1: "B", 2: "C" },
    notVerifiedLabel: "NV",
    legend: {
      A: "Nunca ou raramente (≤1/5 sem ajuda · Não realiza)",
      B: "Com pouca frequência (2–3/5 sem ajuda · Emergente)",
      C: "Muito frequentemente (4–5/5 · ≥70% · Realiza / Dominado)",
      NV: "Não verificado (item não avaliado)",
    },
  },
  contentLicense: "original",
  attribution: `Meus Progressos: um currículo para o ensino de habilidades essenciais para crianças com TEA — ${MEUS_PROGRESSOS_AUTHORS}.`,
  sources: [],
  notes:
    `Checklist de habilidades essenciais (${MEUS_PROGRESSOS_AUTHORS}) em 5 grandes áreas, 20 subáreas e 200 passos hierárquicos (10 por subárea). Critério de domínio: Nível C (≥70% de independência). Ao falhar em um passo, recomenda-se sondar ao menos 3 passos posteriores.`,
  domains: [...COMUNICATIVAS, ...SOCIAIS, ...MOTORAS, ...FUNCIONAIS, ...COGNITIVAS],
};
