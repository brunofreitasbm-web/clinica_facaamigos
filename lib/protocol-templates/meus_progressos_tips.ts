export type TeachingExercise = {
  title: string;
  basic: string;
  intermediate: string;
  advanced: string;
  variation?: string;
};

export type SubareaTeachingGuide = {
  intro?: string;
  exercises: TeachingExercise[];
  extraActivity?: {
    title: string;
    description: string;
  };
};

export const MEUS_PROGRESSOS_TEACHING_TIPS: Record<string, SubareaTeachingGuide> = {
  "Contato visual": {
    intro:
      "O contato visual constitui habilidade essencial para a interação inicial com o cuidador e, posteriormente, com os objetos, sendo fundamental para o desenvolvimento da comunicação.",
    exercises: [
      {
        title: "Exercício 1: Olhar quando chamada pelo nome (esperado por volta dos 6 meses)",
        basic: "A criança busca o contato visual quando um adulto chama seu nome.",
        intermediate: "A criança olha ao ser chamada e sustenta brevemente o olhar (por 1 segundo).",
        advanced: "Ao ser chamada pelo nome, vira o rosto em direção à pessoa e sustenta o olhar (por 5 segundos).",
      },
      {
        title: "Exercício 2: Direcionar e alternar o olhar em atividade lúdica",
        basic: "Atrair a atenção usando objetos como fitas ou bolas coloridas; a criança deverá olhar na direção desses objetos por pelo menos 3 segundos.",
        intermediate:
          "Entregar um brinquedo preferido, aproximar-se enquanto brinca para compartilhar interesse e aumentar gradualmente a distância para 3 metros e depois 5 metros.",
        advanced:
          "Duas pessoas posicionam-se em locais diferentes e chamam a criança alternadamente; ela responde alternando o olhar entre as duas pessoas.",
      },
    ],
  },
  "Comunicação alternativa": {
    intro:
      "O gesto de apontar para o que se deseja é uma habilidade comunicativa fundamental, esperada entre 9 e 18 meses de idade.",
    exercises: [
      {
        title: "Exercício 1: Apontar para um item desejado",
        basic: "Solicitar que a criança aponte encostando o dedo indicador no objeto de interesse; entregar o item e reforçar socialmente com elogios.",
        intermediate: "A criança aponta para o brinquedo de preferência a uma distância de 30 centímetros; entregar o item.",
        advanced: "Solicitar que a criança aponte ao objeto desejado utilizando uma figura/foto correspondente; entregar o item.",
      },
      {
        title: "Exercício 2: Apontar para itens ou ações entre figuras",
        basic: "Solicitar que a criança aponte para o item desejado discriminando-o entre duas figuras apresentadas; entregar o item.",
        intermediate:
          "Apresentar figuras e solicitar que aponte para ações que expressem necessidades ou desejos (ex.: \"sim\", \"não\", \"quero o brinquedo\", \"posso sair\").",
        advanced: "Solicitar que a criança nomeie dez desejos utilizando palavras ou figuras.",
      },
    ],
  },
  "Linguagem expressiva": {
    exercises: [
      {
        title: "Exercício 1: Nomear a si mesma e pessoas da família",
        basic: "Mostrar ao aprendiz sua imagem no espelho pronunciando \"Eu sou...\".",
        intermediate: "Mostrar uma foto dele repetindo seu nome: \"Eu sou...\".",
        advanced:
          "Mostrar fotos dos membros da família para que reconheça os papéis (mamãe, papai etc.) e posteriormente os nomes de cada um, incluindo o próprio.",
      },
      {
        title: "Exercício 2: Solicitar por objetos e atividades favoritas (ex.: hora do lanche)",
        basic: "Posicionar-se próximo à criança, oferecer dois alimentos preferidos e solicitar que escolha um e pegue.",
        intermediate:
          "Solicitar que fale o nome ou emita sons direcionados para pedir o alimento ou objeto desejado; entregar imediatamente.",
        advanced: "Incentivar o aprendiz a emitir até dez sons diferentes para nomear alimentos ou objetos conhecidos, ou mostrá-los em figuras.",
      },
    ],
  },
  "Linguagem receptiva": {
    exercises: [
      {
        title: "Exercício 1: Seguir instruções em contexto lúdico",
        basic: "Dirigir-se à criança olhando nos olhos, chamando pelo nome e dando instrução de 1 passo (ex.: \"pegue o boneco\").",
        intermediate: "Chamar pelo nome olhando no rosto e fornecer instrução de 2 passos (ex.: \"pegue a maçã e a banana\").",
        advanced:
          "Chamar pelo nome e fornecer sequência de 3 passos (ex.: \"vá ao quintal, pegue o carrinho vermelho e a bola verde\").",
      },
      {
        title: "Exercício 2: Identificar partes do corpo",
        basic: "Em frente ao espelho, solicitar que identifique uma parte do rosto (ex.: \"onde está seu nariz?\").",
        intermediate: "Fornecer um círculo pronto e solicitar que desenhe as partes do rosto nomeando-as.",
        advanced:
          "Identificar partes do corpo em figuras, montar quebra-cabeça (cabeça, tronco, membros superiores e inferiores) e desenhar o corpo.",
      },
    ],
  },
  "Resposta emocional": {
    exercises: [
      {
        title: "Exercício 1: Identificar emoções através de figuras",
        basic: "Usar jogos de encaixe ou figuras de emoções e pedir que aponte para a emoção solicitada (ex.: \"Mostre onde está a carinha triste. E a feliz?\").",
        intermediate:
          "Pedir que demonstre o que está sentindo por meio das figuras ou encaixe a peça, questionando como ela se sente (feliz, triste, com raiva etc.).",
        advanced:
          "Contar uma história infantil relacionada a emoções e fazer perguntas (ex.: \"O que a Chapeuzinho Vermelho sentiu quando viu o lobo? O que você sentiria?\").",
      },
      {
        title: "Exercício 2: Identificar emoções demonstradas em copos ilustrados",
        basic: "Desenhar olhos/sobrancelhas em um copo e uma boca com emoção em outro; encaixar o copo branco no transparente e nomear a emoção.",
        intermediate:
          "Desenhar várias bocas expressando emoções no segundo copo e girar para montar diferentes faces, conversando sobre cada emoção.",
        advanced:
          "Mostrar a emoção que aparece no copo, imitar a expressão e pedir que a criança faça igual; registrar fotos/selfies com diferentes expressões.",
      },
    ],
  },
  "Imitação": {
    exercises: [
      {
        title: "Exercício 1: Imitar movimentos grossos em pé",
        basic: "Realizar o movimento de levantar os braços e instruir a criança (ex.: \"Faça igual\").",
        intermediate: "Ao som de uma música conhecida, o aprendiz dança reproduzindo os movimentos executados pelo aplicador.",
        advanced:
          "Imitar sequência de movimentos: levantar um braço, acenar e dar o comando \"sua vez\", podendo adicionar novos gestos em sequência (ex.: mandar beijo).",
      },
      {
        title: "Exercício 2: Imitação utilizando objetos",
        basic: "Usar boneco, pratinhos e colher simulando alimentar o bebê e dar o comando \"faça igual\" ou \"faça assim\".",
        intermediate: "Realizar gestos que imitem animais e pedir que a criança reproduza e adivinhe qual animal é.",
        advanced: "Seguir regras em um jogo imitando as ações de outras pessoas.",
      },
    ],
  },
  "Tolerância": {
    exercises: [
      {
        title: "Exercício 1: Jogo da memória (com personagens preferidos)",
        basic: "Utilizar apenas 2 pares de peças e jogar normalmente, permitindo que a criança vença nas primeiras partidas para se sentir motivada.",
        intermediate: "Utilizar 3 pares de peças e jogar normalmente.",
        advanced:
          "Utilizar 5 pares e aumentar gradativamente até usar todas as peças, ampliando o tempo de envolvimento na atividade.",
      },
      {
        title: "Exercício 2: Bambolês",
        basic: "Colocar 1 bambolê no chão; permanecer dentro ao ouvir \"dentro\" até ouvir \"fora\".",
        intermediate:
          "Colocar 2 bambolês (aplicador e criança) e trocar de lugar quando a música parar, aguardando o tempo combinado (ex.: 1 minuto).",
        advanced: "Espalhar bambolês de cores diferentes no chão e trocar para o bambolê da cor indicada a cada comando.",
      },
    ],
  },
  "Brincar": {
    exercises: [
      {
        title: "Exercício 1: Quebra-cabeça progressivo (mesmo tema)",
        basic: "Instruir a criança a montar um quebra-cabeça de 2 peças.",
        intermediate: "Instruir a criança a montar um quebra-cabeça de 4 peças.",
        advanced: "Instruir a criança a montar um quebra-cabeça de 8 peças.",
      },
      {
        title: "Exercício 2: Fantoches, bonecos e livros de história",
        basic: "Brincar livremente utilizando fantoches e explorando texturas.",
        intermediate: "Utilizar fantoches para reproduzir uma história curta de 2 minutos.",
        advanced: "Manter a concentração ouvindo uma história contada a partir de um livro durante 5 minutos.",
      },
    ],
  },
  "Motor global": {
    exercises: [
      {
        title: "Exercício 1: Caminhar sobre corda ou segurando objetos",
        basic: "Caminhar sobre uma corda estendida no chão.",
        intermediate: "Caminhar equilibrando um ovo ou uma bolinha em uma colher.",
        advanced:
          "Caminhar com um copo com água e despejar em uma bacia, repetindo o movimento (pode evoluir para pescar letrinhas/objetos leves com coador).",
      },
      {
        title: "Exercício 2: Pular conforme instruções",
        basic: "Pular com os dois pés juntos.",
        intermediate: "Brincar pulando em um só pé.",
        advanced: "Pular obstáculos de 20 cm de altura.",
      },
    ],
  },
  "Motor fino": {
    exercises: [
      {
        title: "Exercício 1: Utilizar garrafas com tampa",
        basic: "Ensinar a desenroscar a tampa quando desejar água ou suco.",
        intermediate: "Enroscar a tampa da garrafa ao terminar de beber.",
        advanced:
          "Colar EVAs coloridos nos rótulos e tampas; a criança enrosca a tampa pareando a cor do rótulo com a cor da tampa.",
      },
      {
        title: "Exercício 2: Manipular pompons com utensílios de pinça",
        basic: "Posicionar um pompom sobre a mesa e instruir a pegá-lo com utensílio de pinça (ex.: pegador de macarrão).",
        intermediate: "Usar pinça para pegar dois ou mais pompons e colocá-los em um recipiente.",
        advanced:
          "Forrar caixas com as cores dos pompons a 1 metro de distância; a criança transporta cada pompom até a caixa da cor correspondente.",
      },
    ],
  },
  "Interação com objetos": {
    exercises: [
      {
        title: "Exercício: Diferentes posições com o corpo e objetos",
        basic: "Dentro e fora: usando uma caixa de papelão, solicitar que a criança entre na caixa e saia dela.",
        intermediate: "Com a mesma caixa, solicitar que a erga com ambas as mãos acima da cabeça.",
        advanced: "Caminhar entre obstáculos, passar por baixo de uma mesa e andar sobre uma corda.",
      },
    ],
  },
  "Interação com bola": {
    exercises: [
      {
        title: "Exercício 1: Brincar com a bola livremente",
        basic: "Lançar a bola para a criança solicitando que a segure com ambas as mãos.",
        intermediate: "Pedir que jogue a bola de volta dizendo \"agora é sua vez\".",
        advanced: "Jogar com a criança alternando turnos por 3 minutos.",
      },
      {
        title: "Exercício 2: Jogar a bola no cesto",
        basic: "Arremessar a bola com ambas as mãos em um cesto a 50 cm de distância.",
        intermediate: "Arremessar a bola com ambas as mãos em um cesto a 1 metro de distância.",
        advanced: "Arremessar a bola com ambas as mãos em um cesto a 2 metros de distância.",
      },
    ],
  },
  "Higiene pessoal": {
    exercises: [
      {
        title: "Exercício 1: Simular ações de banho com boneco preferido",
        basic: "Pedir que a criança lave o boneco simulando um banho.",
        intermediate: "Pedir que seque o boneco utilizando uma toalha.",
        advanced: "Usar boneco com roupas: retirar roupas, dar banho, secar com toalha e vestir novamente.",
      },
      {
        title: "Exercício 2: Escovar os dentes",
        basic: "Usar brinquedo que abra a boca (ex.: dinossauro) e escova de dentes para ensinar a escovação explicando a importância da higiene bucal.",
        intermediate: "Permitir que a criança escove os dentes do brinquedo orientando passo a passo.",
        advanced: "Escovar os próprios dentes em frente ao espelho com orientação passo a passo e auxílio quando necessário.",
      },
    ],
    extraActivity: {
      title: "Brincadeira do Lobo (rotina de higiene e previsibilidade)",
      description:
        "Em roda ou alternando turnos (\"minha vez, sua vez\"), entoa-se: \"Vamos passear na floresta enquanto Seu Lobo não vem. Lobo, o que estás fazendo?\". O lobo responde com gestos ações de rotina antes de sair (\"Estou vestindo a roupa\", \"Estou escovando os dentes\", \"Estou penteando os cabelos\", \"Estou colocando as meias\", \"Estou calçando os tênis\", \"Estou pegando a mochila\") até responder a hora e iniciar a pega.",
    },
  },
  "Vestuário": {
    exercises: [
      {
        title: "Exercício 1: Retirar a roupa",
        basic: "Pedir que retire a calça para tomar banho ou ir ao banheiro.",
        intermediate: "Pedir que retire a camisa com ajuda.",
        advanced: "Pedir que retire a calça e a camisa sem ajuda.",
      },
      {
        title: "Exercício 2: Vestir a roupa",
        basic: "Após o adulto vestir a calça até os joelhos, a criança finaliza sozinha.",
        intermediate: "Vestir a calça sozinha, sem ajuda.",
        advanced: "Vestir a calça e a camisa sozinha, sem ajuda.",
      },
    ],
  },
  "Uso do banheiro": {
    exercises: [
      {
        title: "Exercício 1: Simular uso do banheiro com bonecos",
        basic: "Demonstrar que o boneco apresenta sinais de precisar ir ao banheiro e conduzi-lo até o banheiro simulado (caixa de papelão).",
        intermediate: "Instruir a remover a calça do boneco para utilizar o vaso sanitário de brinquedo/garrafa PET cortada.",
        advanced: "Pedir que vista a calça do boneco e elogiar por ter utilizado o vaso sanitário.",
      },
      {
        title: "Exercício 2: Implementação de rotina para uso do banheiro",
        basic: "Apresentar figuras relacionadas ao uso do banheiro.",
        intermediate: "Utilizar histórias sociais sobre o uso do banheiro.",
        advanced: "Construir um caminho lúdico (tapetes, bolas coloridas ou personagens preferidos) indicando a localização do banheiro.",
      },
    ],
  },
  "Alimentação": {
    exercises: [
      {
        title: "Exercício 1: Simular refeição com bonecos e utensílios",
        basic: "Instruir a criança a brincar de alimentar o boneco.",
        intermediate: "Brincar de alimentar o boneco alternando turnos.",
        advanced:
          "Brincar de colocar a mesa (toalha, pratinhos, talheres, copos) e sentar os bonecos; em casa, ajudar a pôr a mesa fazendo correspondência 1-para-1.",
      },
      {
        title: "Exercício 2: Preparar alimentos com auxílio de um responsável",
        basic: "Descascar e cortar uma banana.",
        intermediate: "Descascar e cortar banana e maçã preparando uma salada de frutas.",
        advanced: "Preparar um bolo ou outra receita permitindo que a criança participe do processo.",
      },
    ],
  },
  "Atenção conjunta": {
    exercises: [
      {
        title: "Exercício: Atividades e brincadeiras mediadas por outra(s) pessoa(s)",
        basic: "Empilhar blocos para construir uma torre, colocando um bloco por vez em alternância.",
        intermediate:
          "Montar uma ponte com peças de encaixe entregues uma por vez; a criança precisa olhar para pegar a peça e encaixá-la.",
        advanced:
          "Adivinhação: esconder um objeto em uma caixa e dar dicas graduais (ex.: animal → 4 patas → faz \"au-au\"). Para crianças não verbais, oferecer figuras (2, 3, 4+) para apontar após as dicas.",
      },
    ],
  },
  "Comportamento exploratório": {
    exercises: [
      {
        title: "Exercício 1: Reconhecimento de objetos em cômodos da residência",
        basic: "Apresentar um objeto/foto da cozinha (ex.: geladeira) e solicitar que entregue a figura correspondente.",
        intermediate: "Adicionar outros itens do mobiliário da cozinha, um de cada vez.",
        advanced:
          "Desenhar em cartolina espaços de dois cômodos (ex.: quarto e cozinha) e pedir que cole as figuras nos cômodos respectivos, nomeando se possível.",
      },
      {
        title: "Exercício 2: Montagem de um carrinho",
        basic: "Apresentar figura de carrinho explicando rodas e portas; entregar em forma de quebra-cabeça para montar e apontar partes.",
        intermediate: "Entregar massinha para modelar um carrinho, perguntando \"Onde estão as rodas?\" e \"Onde estão as portas?\".",
        advanced: "Montar um carrinho com peças de encaixe entregando as peças e nomeando (\"Olha, aqui está a roda\").",
      },
    ],
  },
  "Combinações": {
    exercises: [
      {
        title: "Exercício 1: Combinações entre figuras, objetos ou palavras",
        basic: "Colocar 3 objetos na mesa e entregar 3 fotos correspondentes, uma por vez, para fazer a combinação objeto-foto.",
        intermediate: "Colocar 3 figuras distintas na mesa e entregar 3 figuras idênticas para pareamento.",
        advanced: "Entregar 5 figuras (ex.: personagens) e cartões com os nomes escritos para parear nome e figura.",
        variation: "Em vez dos nomes, usar cartões com objetos relacionados a cada figura/personagem.",
      },
      {
        title: "Exercício 2: Meios de transporte e locais de deslocamento",
        basic: "Apresentar cartões de meios de transporte (carro, avião, trem, barco) e entregar cartões iguais para parear.",
        intermediate:
          "Contar breve história relacionando cada transporte ao local (água, céu, estrada, trilhos) e pedir que combine transporte e local.",
        advanced: "Parear o meio de transporte com a palavra correspondente.",
      },
    ],
  },
  "Uso do lápis": {
    exercises: [
      {
        title: "Exercício 1: Unir pontos para formar figuras geométricas simples",
        basic: "Fazer 2 pontos para o aplicador conectar e 2 para a criança conectar após demonstração (linhas retas verticais ou horizontais).",
        intermediate: "Repetir com 4 pontos formando um quadrado.",
        advanced: "Entregar folha com 3 pontos para conectar formando um triângulo, observando demonstração ou modelo pronto.",
      },
      {
        title: "Exercício 2: Desenho livre (do giz de cera grosso ao lápis comum)",
        basic: "Fixar folha grande na parede para desenhar livremente com giz de cera grosso, giz colorido ou tinta guache.",
        intermediate:
          "Na mesa, oferecer folha A4 para desenhar com giz de cera ou lápis, incentivando a descrever o que desenhou.",
        advanced:
          "Em folha ofício, desenhar com lápis preto algo simples e compatível com o que disse ter desenhado (permitido colorir).",
      },
    ],
  },
};
