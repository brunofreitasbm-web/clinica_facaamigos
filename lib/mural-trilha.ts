// lib/mural-trilha.ts
// Trilha de boas-vindas sugerida do mural da família (migration 20261221020000):
// posts numerados que cada criança recebe na ordem, a partir do primeiro acesso da
// família. `gapDays` = dias depois do post anterior da trilha (o 1º sai na primeira
// rodada depois do acesso). 3 e 4 alternados dão 2 posts por semana.
// Textos aprovados pelo dono do projeto em 21/12/2026 (doc "Programação do Mural da
// Família"). Sem data, preço, telefone ou promessa de resultado, porque a família
// pode ler em qualquer mês. Os textos 1, 2 e 9 passam pela responsável técnica. O post 3 é o do cupom de 60%
// (lib/mural-cupom-pure.ts): o portal mostra o botão "Pegar meu cupom" dentro dele.

export type TrackSuggestion = { position: number; gapDays: number; body: string; options: readonly string[] | null };

export const TRACK_DEFAULT_GAP_DAYS = 3;

export const SUGGESTED_TRACK: readonly TrackSuggestion[] = [
  {
    position: 1,
    gapDays: 0,
    options: null,
    body: "Oi, família! Aqui é a Isabella Freitas, psicóloga infantil e idealizadora do FaçaAmigos. Que alegria ter vocês no nosso Mural da Família. Quero começar contando o que faz o Método FaçaAmigos ser diferente. O foco é total no desenvolvimento da criança: conhecemos cada uma onde ela é mais ela mesma, brincando, e só então montamos um plano sob medida para ela. Mas a gente sabe que nenhuma criança caminha sozinha. Vocês, que estão com ela todos os dias, são parte fundamental desse processo, e por isso o nosso olhar também é para vocês. Este mural nasceu desse cuidado. Com carinho, Isabella.",
  },
  {
    position: 2,
    gapDays: 3,
    options: null,
    body: "No Método FaçaAmigos, cuidar da criança também é cuidar de quem cuida. Na prática, isso quer dizer escutar vocês desde a anamnese, contar o que observamos nas sessões, orientar sobre como apoiar em casa e abrir espaço para as suas dúvidas. O que acontece em casa, na escola e no fim de semana ajuda a equipe a entender melhor o seu filho ou a sua filha. Por isso, sempre que algo mudar, conte para a gente pelo campo de mensagens aqui do portal. Ele é o nosso canal oficial e o mais rápido: a supervisão da clínica vê a sua mensagem na hora. A sua parte nesse processo é tão importante quanto a nossa.",
  },
  {
    position: 3,
    gapDays: 4,
    options: null,
    body: "Um presente para a família toda: vocês ganharam um cupom de 60% de desconto para viver um momento leve juntos no Playground FaçaAmigos ou no Circuito FaçaAmigos. É só tocar em \"Pegar meu cupom\" aqui embaixo, e o código aparece na hora. Depois, mostre o código no caixa da unidade que preferir. O cupom é só seu, vale por 15 dias e pode ser usado uma vez. Aproveitem!",
  },
  {
    position: 4,
    gapDays: 3,
    options: ["Dicas para a rotina em casa", "Direitos e benefícios", "Novidades do FaçaAmigos", "Encontros com outras famílias"],
    body: "Para que serve este mural? Para deixar vocês por dentro do que acontece no FaçaAmigos, trazer conteúdo confiável e sem jargão para o dia a dia e aproximar as famílias que caminham junto com a gente. Sempre que tiver novidade, você recebe um e-mail avisando. E lembre: para falar com a equipe, o campo de mensagens do portal é o caminho oficial e mais rápido, porque a supervisão da clínica vê na hora. Agora queremos ouvir vocês: o que mais ajudaria a sua família a encontrar por aqui?",
  },
  {
    position: 5,
    gapDays: 4,
    options: ["Hora de dormir", "Hora de comer", "Sair de casa no horário", "Desligar as telas"],
    body: "Sabia que o FaçaAmigos tem uma área só para pais no site? São guias curtos, escritos por psicóloga, sem jargão e sem julgamento, como \"Birra ou crise?\" e \"Rotina visual em casa\", e um glossário que traduz TEA, ABA, CIPTEA e outras siglas. Está tudo em institutofacaamigos.com.br/aprender. E para a gente escrever sobre o que mais importa: qual momento do dia pede mais paciência na sua casa hoje?",
  },
  {
    position: 6,
    gapDays: 3,
    options: null,
    body: "Vocês sabiam que o FaçaAmigos também tem playground? Fica no Parque Shopping e no Shopping Bosque Grão-Pará e é para todas as crianças de 0 a 12 anos, com ou sem laudo, então irmãos, primos e amigos podem ir juntos. Tem mediadores, abafadores de ruído e um canto de descompressão, e não precisa agendar. Para uma primeira visita mais tranquila, prefira o Horário Inclusivo, das 10h às 16h. Com laudo ou CIPTEA, a criança tem meia-entrada. Quando forem, tirem uma foto e marquem @facaamigos.belem no Instagram. Antes de repostar, a gente pede a autorização de vocês por mensagem. Saiba mais em institutofacaamigos.com.br/playground",
  },
  {
    position: 7,
    gapDays: 4,
    options: ["Já temos a carteira", "Estamos providenciando", "Ainda não sei como pedir", "Não se aplica a nós"],
    body: "Direito não deveria depender de sorte. No nosso site tem uma página que explica, passo a passo, os principais direitos da pessoa autista e neurodivergente: CIPTEA, BPC, cobertura das terapias pelo plano de saúde, matrícula e apoio na escola, atendimento prioritário e mais. Para cada um, você vê quem tem direito, o que levar e o que fazer se negarem. Os pedidos são gratuitos, então desconfie de quem cobra para dar entrada. Acesse institutofacaamigos.com.br/direitos. E conta pra gente: vocês já têm a CIPTEA?",
  },
  {
    position: 8,
    gapDays: 3,
    options: null,
    body: "Sabe aquele momento do passeio no shopping em que a criança já cansou de tudo? No térreo do Parque Shopping Belém, em frente à C&A, fica o Circuito FaçaAmigos: carrinhos, motos, jipes e pelúcias elétricas para a criança dirigir numa pista segura, com a nossa equipe acompanhando de perto. Não precisa agendar: funciona de segunda a sábado, das 10h às 22h, e no domingo, das 12h às 21h. Se forem, registrem o momento e marquem @facaamigos.belem no Instagram. Antes de repostar, pedimos a autorização de vocês por mensagem. Saiba mais em institutofacaamigos.com.br/circuito",
  },
  {
    position: 9,
    gapDays: 4,
    options: null,
    body: "Já faz quase um mês que vocês acompanham o Mural da Família, e queremos agradecer por cada leitura e cada voto. Se vocês tiverem um minutinho, uma ajuda que faz muita diferença: contar no Google como está sendo a experiência com o FaçaAmigos. Outras famílias que procuram apoio em Belém leem essas avaliações antes de dar o primeiro passo, e a sua sinceridade ajuda a gente a melhorar. É só abrir https://g.page/r/CUpdqF5yECeVEBM/review e escrever do seu jeito. Obrigada por caminharem com a gente!",
  },
];
