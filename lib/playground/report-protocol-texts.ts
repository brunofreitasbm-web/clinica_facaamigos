/**
 * Textos fixos do relatório psicológico, copiados do modelo validado pela
 * psicóloga. Única troca: "Playground" virou METHOD_NAME. Nada daqui é escrito
 * pela IA (IA inventa citação e muda texto validado).
 */
export const METHOD_NAME = "Método FaçaAmigos (Avaliação em ambiente naturalístico)";

export const MOTTO = "Servir com amor, transformando diferença em vínculo e vínculo em autonomia.";

export const CONFIDENTIAL_NOTICE = "Documento confidencial, destinado à família ou responsável legal.";

export const INSTRUMENT = "VB-MAPP — Verbal Behavior Milestones Assessment and Placement Program (Sundberg, 2014).";

export const OBJECTIVE =
  "A presente avaliação tem como finalidade realizar o mapeamento funcional das habilidades da criança, com vistas a subsidiar o delineamento inicial (ou a revisão) do plano de intervenção terapêutica. A partir de observações clínicas sistemáticas e da aplicação de instrumento fundamentado nos princípios da Análise do Comportamento Aplicada (ABA), são descritas as competências atualmente observadas, bem como os repertórios em processo de aquisição ou que demandam fortalecimento, de modo a orientar um planejamento terapêutico individualizado, estruturado e funcionalmente relevante para o desenvolvimento global da criança.";

export const PROCEDURE_NATURE =
  "O repertório comportamental da criança é avaliado e monitorado por meio de procedimentos fundamentados na Análise do Comportamento Aplicada (ABA), com a finalidade de identificar repertórios instalados, delinear metas programáticas específicas e ampliar competências já consolidadas. O modelo de ensino de referência contempla o Treinamento por Tentativas Discretas (DTT), que possibilita o ensino sistemático e estruturado de habilidades, e, de forma complementar, estratégias de Ensino em Ambiente Natural (NET), que favorecem a generalização dos repertórios, a exposição a reforçadores naturais e a funcionalidade das habilidades adquiridas.";

export const PROCEDURE_INSTRUMENT =
  "As habilidades de linguagem e aprendizagem foram avaliadas por meio do VB-MAPP — Verbal Behavior Milestones Assessment and Placement Program (Sundberg, 2014), fundamentado na análise do comportamento verbal de B. F. Skinner (1957). O instrumento é composto por cinco componentes — Avaliação de Marcos, Avaliação de Barreiras, Avaliação de Transição, Análise de Tarefas e Guia de Currículo/Posicionamento — que possibilitam analisar habilidades de linguagem e de outras áreas do desenvolvimento e orientar objetivos instrucionais individualizados. A Avaliação de Marcos organiza 170 marcos em três níveis de desenvolvimento — Nível 1 (0 a 18 meses), Nível 2 (18 a 30 meses) e Nível 3 (30 a 48 meses). Cada marco recebe 1 ponto quando a habilidade é demonstrada, 0,5 ponto quando parcialmente demonstrada e 0 quando ausente; neste espaço, lançam-se as somas por domínio em cada nível (0 a 5). Por ser um instrumento referenciado a critério, o VB-MAPP descreve o repertório atual da criança frente aos marcos esperados, sem gerar escores normativos ou diagnósticos.";

export const METHOD_INTRO = `A avaliação segue o Método FaçaAmigos, o jeito de cuidar de cada criança do primeiro acolhimento até a alta, que une a ciência do comportamento, a observação da criança em ambiente naturalístico e a participação da família em todas as etapas, a serviço do propósito do FaçaAmigos: “${MOTTO}” Avalia-se a criança pelo ${METHOD_NAME} porque ela se mostra de verdade quando está brincando, à vontade e motivada: a avaliação inicial acontece no ambiente mais naturalístico possível, e não só em uma sala estruturada, e esse olhar real e fiel dos comportamentos é a base de um plano feito sob medida para cada criança. O passo a passo é o seguinte:`;

/** `encounters` vem dos registros da avaliação, ex.: "5 encontros de 2 horas". */
export function methodSteps(encounters: string, place: string): [string, string][] {
  return [
    ["Anamnese", "conversa com a família para conhecer a história da criança, suas preocupações e o que é mais importante para a família."],
    [METHOD_NAME, `um profissional mediador acompanha a criança brincando no espaço inclusivo do FaçaAmigos, em ${encounters}, no ${place}. É assim que se observa como a criança se comunica, interage e se regula no dia a dia, em ambiente naturalístico.`],
    ["Relatório, devolutiva e plano", "a supervisão do Centro de Terapias analisa os dados da avaliação e constrói o relatório; depois, na devolutiva, conta à família o que foi observado e constrói, junto com ela, o Plano de Ensino Individualizado (PEI)."],
    ["Terapias", "as terapias acontecem no Centro de Terapias, com as áreas trabalhando em conjunto sobre o mesmo plano."],
    ["Prática na vida real", "a criança pratica em ambiente naturalístico o que aprendeu, e a família recebe orientações para apoiar em casa, na escola e na comunidade."],
    ["Acompanhamento", "o plano é revisado periodicamente e a evolução é comparada ao longo do tempo; quando as metas são atingidas, planejam-se a alta ou a transição."],
  ];
}

export const RESULTS_INTRO =
  "Esta avaliação fornece subsídios para que família e profissionais compreendam o repertório atual da criança e os fatores que interferem na aquisição de novas habilidades, orientando um currículo de ensino de competências de linguagem, sociais e de aprendizagem. Os resultados a seguir referem-se às habilidades avaliadas no momento da aplicação, nos domínios contemplados pelo protocolo.";

export const DETAIL_CAVEAT = "A descrição do que foi observado limita-se ao que a pontuação e as observações lançadas permitem afirmar.";

export const NOT_EVALUATED =
  "Este domínio não pôde ser avaliado neste momento — não houve pontuação lançada nos seus níveis, por não ter sido possível organizar as condições necessárias à observação adequada do repertório ou por não ter sido contemplado nesta etapa da avaliação. Nenhuma afirmação é feita sobre o desempenho da criança neste domínio.";

export const NOT_EVALUATED_RECOMMENDATION =
  "Recomenda-se avaliar este domínio em momento oportuno, com atividades e materiais adequados à observação do repertório, para completar o perfil e orientar o planejamento.";

export const BARRIERS =
  "Na Avaliação de Barreiras do VB-MAPP identificam-se fatores que interferem na aprendizagem e na aquisição de novas habilidades. Cada barreira é pontuada na escala: 0 — sem problemas; 1 — problemas ocasionais; 2 — problemas moderados; 3 — problemas persistentes; 4 — problemas severos. Quanto menor a pontuação, menor a interferência na aprendizagem.";

export const TRANSITION =
  "Na Avaliação de Transição são pontuadas 18 áreas, de 1 a 5 cada (90 pontos possíveis); quanto maior a pontuação, maior a prontidão para ambientes educacionais menos restritivos.";

export const NOT_IN_THIS_STAGE = "Não avaliada nesta etapa. Nenhuma afirmação é feita sobre este componente.";

export const CONCLUSION_CAVEATS = [
  "O perfil de aprendizagem deve ser lido em conjunto com a Avaliação de Barreiras assim que ela for pontuada, pois as barreiras indicam onde o plano precisa de estratégias específicas para que a aprendizagem avance.",
  "Ressalta-se que este relatório comunica a atuação profissional e os achados da avaliação realizada, não tendo como finalidade a produção de diagnóstico psicológico, nos termos do art. 11 da Resolução CFP nº 06/2019. Os dados aqui apresentados devem subsidiar o planejamento da intervenção e ser reavaliados periodicamente, considerando a natureza dinâmica do desenvolvimento.",
  "Recomenda-se a continuidade do plano de ensino e de intervenção com ênfase nos repertórios em desenvolvimento, integrando estratégias baseadas em ABA e oportunidades de aprendizagem em ambientes naturais, com reavaliação do repertório por nova aplicação do VB-MAPP em 6 meses, ou em prazo menor caso haja mudança significativa no quadro.",
];

export const REFERRALS_INTRO =
  "As sugestões a seguir consideram as terapias oferecidas pela clínica e indicam apenas as que a necessidade observada nesta avaliação justifica, cada uma com o motivo ligado ao domínio pontuado. Nenhum encaminhamento aqui é uma prescrição.";

export const COMPLEMENTARY_REFERRAL =
  "Consultas médicas de acompanhamento: manter o acompanhamento do desenvolvimento global com a pediatria e/ou a neuropediatria de referência da família (a clínica também oferece consultas de Neuropediatria, Pediatria, Otorrinolaringologia, Ortopedia e Psiquiatria, caso a família prefira realizá-las no mesmo serviço). Esta sugestão não afirma necessidade clínica.";

export const CONFIDENTIALITY_CLOSING =
  "Este documento é de caráter sigiloso e destina-se exclusivamente à finalidade indicada no item de identificação; não pode ser utilizado para fins outros que não aquele apontado. Após a entrega, a autora não se responsabiliza pelo uso dado ao documento pela pessoa, grupo ou instituição destinatária.";

export const REFERENCES = [
  "SUNDBERG, M. L. VB-MAPP: Verbal Behavior Milestones Assessment and Placement Program. 2ª ed. Concord, CA: AVB Press, 2014.",
  "SKINNER, B. F. Verbal Behavior. New York: Appleton-Century-Crofts, 1957.",
  "CONSELHO FEDERAL DE PSICOLOGIA. Resolução CFP nº 06/2019 — documentos escritos produzidos pela psicóloga no exercício profissional.",
];

export const VALIDITY =
  "Validade: o conteúdo deste relatório é válido por 6 (seis) meses a contar da data de emissão, em razão da natureza dinâmica do desenvolvimento infantil.";

export const AREAS = {
  linguagem: "Linguagem e Comunicação — Fonoaudiologia (com Terapia ABA)",
  visual: "Percepção Visual e Brincar — Terapia Ocupacional",
  social: "Comportamento Social e Rotinas de Grupo — Psicologia e Treino de Habilidades Sociais",
  motor: "Motricidade e Imitação — Psicomotricidade (com Terapia ABA)",
  academico: "Aprendizagem e Habilidades Acadêmicas — Psicopedagogia",
} as const;

export type DomainText = {
  /** Nome no banco (protocol_items.domain). */
  key: string;
  label: string;
  area: keyof typeof AREAS;
  levels: (1 | 2 | 3)[];
  definition: string;
  specialty: string;
  /** Complemento validado da recomendação. Ausente: quem revisa escreve. */
  recommendation?: string;
  /** Objetivo geral do PEI. Ausente nos domínios que o modelo validado não traz. */
  goal?: string;
};

const FONO = "Fonoaudiologia e Terapia ABA";
const TO = "Terapia Ocupacional";
const SOCIAL = "Treino de Habilidades Sociais e Psicologia";
const PEDAGOGIA = "Psicopedagogia";

/** Ordem do modelo validado. */
export const DOMAINS: DomainText[] = [
  {
    key: "Mando", label: "Mando", area: "linguagem", levels: [1, 2, 3], specialty: FONO,
    definition: "O mando é o operante verbal evocado por uma operação motivadora (privação, saciação ou estimulação aversiva) e reforçado de forma específica pelo item ou ação solicitados: é o pedido funcional, como solicitar água quando há sede. É a base da comunicação funcional, pois permite à criança obter reforçadores e remover condições aversivas por meio da linguagem.",
    recommendation: "ampliar a espontaneidade dos mandos sob diferentes operações motivadoras, diversificar itens, ações e parceiros, aumentar a complexidade das emissões (de palavras isoladas a frases) e reduzir gradualmente as dicas, favorecendo autonomia comunicativa",
    goal: "Promover o desenvolvimento do mando, ampliando a emissão espontânea e funcional de pedidos, de forma clara e independente, em variados contextos, pessoas e ambientes.",
  },
  {
    key: "Tato", label: "Tato", area: "linguagem", levels: [1, 2, 3], specialty: FONO,
    definition: "O tato é o operante verbal sob controle de estímulos não verbais (objetos, ações, eventos e propriedades do ambiente) e mantido por reforçamento social generalizado: ao ver um cachorro, a criança diz “cachorro”. Diferente do mando, não é evocado pela motivação, mas pela presença do estímulo.",
    recommendation: "expandir o repertório de tatos para itens, ações, atributos, funções e relações entre estímulos, com treino em múltiplos exemplares e contextos, aumentando os tatos espontâneos e as descrições em frases mais elaboradas",
    goal: "Ampliar o repertório de tatos, favorecendo a nomeação de objetos, ações e características em diferentes contextos, com generalização e uso espontâneo da linguagem.",
  },
  {
    key: "Resposta de ouvinte", label: "Comportamento de ouvinte", area: "linguagem", levels: [1, 2, 3], specialty: FONO,
    definition: "O comportamento de ouvinte é a resposta não verbal sob controle do comportamento verbal de outra pessoa — olhar, apontar, selecionar ou executar uma ação diante de uma instrução ou pergunta, como pegar a bola ao ouvir “pegue a bola”. É a base receptiva para seguir instruções e participar de rotinas.",
    recommendation: "ampliar a complexidade das instruções (mais componentes, atributos simultâneos e sequências mais longas), em conjuntos maiores e menos organizados, reduzindo o controle instrucional direto e favorecendo a autonomia em contextos naturais",
    goal: "Ampliar as habilidades de ouvinte, com compreensão e resposta a instruções simples e combinadas e identificação de objetos, ações e características em diferentes contextos.",
  },
  {
    key: "Ecoico", label: "Ecoico", area: "linguagem", levels: [1, 2], specialty: FONO,
    definition: "O ecoico é o operante verbal em que a criança repete sons, sílabas, palavras ou frases modelados por outra pessoa, com correspondência ponto a ponto e semelhança formal com o modelo. É a ponte entre a percepção auditiva e a produção verbal independente e sustenta a aprendizagem de novas palavras.",
    recommendation: "fortalecer a precisão e a fluência das repetições, expandir combinações silábicas e transferir o repertório ecoico para operantes funcionais (mandos, tatos e intraverbais) em situações naturais de comunicação",
    goal: "Desenvolver e consolidar o repertório ecoico, ampliando a imitação vocal de sons, sílabas e palavras como base para a linguagem expressiva.",
  },
  {
    key: "Vocalização espontânea", label: "Comportamento vocal espontâneo", area: "linguagem", levels: [1], specialty: FONO,
    definition: "O comportamento vocal espontâneo é a produção de sons, sílabas, palavras e frases ao longo do dia sem modelo ou instrução imediata, com variedade de sons e entonação. É um repertório verbal inicial e indicador da força da vocalização como comportamento.",
    recommendation: "aumentar a frequência, a variedade e a diversidade prosódica das vocalizações espontâneas e integrá-las a operantes funcionais (mandos, tatos e intraverbais), em diferentes contextos sociais",
    goal: "Ampliar o repertório vocal espontâneo, estimulando produções variadas de sons e palavras ao longo do dia e seu uso funcional na comunicação.",
  },
  {
    key: "LRFFC", label: "Ouvinte por função, característica e classe (LRFFC)", area: "linguagem", levels: [2, 3], specialty: FONO,
    definition: "A resposta de ouvinte por função, característica e classe (LRFFC) é a seleção de itens a partir de descrições verbais sobre sua função (“você come…”), características (cor, forma, partes) ou classe (categoria), sem nomeação direta do item. Indica discriminações receptivas mais complexas e abstratas.",
  },
  {
    key: "Intraverbal", label: "Intraverbal", area: "linguagem", levels: [2, 3], specialty: FONO,
    definition: "O intraverbal é o operante verbal controlado pelo comportamento verbal de outra pessoa sem correspondência ponto a ponto com a resposta — responder a perguntas, completar frases e conversar, como responder “água” a “o que você bebe quando tem sede?”. Sustenta a conversação e o raciocínio verbal.",
  },
  {
    key: "Estrutura linguística", label: "Estrutura linguística", area: "linguagem", levels: [2, 3], specialty: FONO,
    definition: "A estrutura linguística reúne os repertórios que permitem produzir e compreender frases gramaticalmente organizadas — vocabulário receptivo e expressivo, combinações de palavras, flexões, prosódia e inteligibilidade da fala — formando enunciados coerentes e funcionais ao contexto.",
  },
  {
    key: "Percepção visual e pareamento", label: "Percepção visual e pareamento ao modelo", area: "visual", levels: [1, 2, 3], specialty: TO,
    definition: "A percepção visual e o pareamento ao modelo envolvem identificar, discriminar e relacionar estímulos visuais — parear itens idênticos e não idênticos, classificar por cor, forma e categoria e completar padrões e sequências. São pré-requisitos para linguagem, leitura, escrita, atividades acadêmicas e tarefas de vida diária.",
    recommendation: "ampliar discriminações visuais mais refinadas e pareamentos não idênticos em conjuntos maiores e desorganizados, integrar percepção visual a planejamento motor e resolução de problemas e avançar para categorização e padrões em contextos naturais e funcionais",
    goal: "Desenvolver discriminações visuais complexas, pareamento e organização perceptual, permitindo operar com estímulos menos estruturados e com maior demanda de atenção e memória visual.",
  },
  {
    key: "Brincar independente", label: "Brincar independente", area: "visual", levels: [1, 2, 3], specialty: TO,
    definition: "O brincar independente é a capacidade de engajar-se espontaneamente em atividades lúdicas sem prompts ou assistência constantes do adulto — explorar materiais, usar brinquedos conforme sua função, brincar de faz de conta e manter-se na atividade. Contribui para autonomia, aprendizagem e participação social.",
    recommendation: "ampliar a duração e a variedade do engajamento autônomo, diversificar materiais e cenários, introduzir brincadeiras simbólicas mais complexas com sequências e papéis e integrar habilidades motoras finas e grossas ao brincar",
    goal: "Promover a capacidade de engajar-se autonomamente em atividades lúdicas por períodos mais prolongados, usando brinquedos de forma funcional, exploratória ou construtiva.",
  },
  {
    key: "Comportamento social e brincar social", label: "Comportamento social e brincar social", area: "social", levels: [1, 2, 3], specialty: SOCIAL,
    definition: "O comportamento social e o brincar social envolvem interagir funcionalmente com pares e adultos em atividades lúdicas — do brincar paralelo às brincadeiras cooperativas com negociação, turnos e comunicação. Seu desenvolvimento sustenta socialização, regulação emocional e participação em ambientes educacionais e sociais.",
    recommendation: "ampliar a frequência e a qualidade das interações espontâneas com pares (iniciação, manutenção de turnos e reciprocidade), fortalecer respostas sociais intraverbais em contextos naturais e expandir brincadeiras cooperativas estruturadas e semiestruturadas",
    goal: "Promover interações sociais positivas, incluindo aproximação, contato visual, participação em brincadeiras compartilhadas e uso funcional de brinquedos com pares.",
  },
  {
    key: "Comportamento em grupo", label: "Rotinas de sala de aula e habilidades de grupo", area: "social", levels: [2, 3], specialty: SOCIAL,
    definition: "As rotinas de sala de aula e habilidades de grupo reúnem atenção, cooperação e participação em atividades coletivas — seguir instruções gerais, esperar a vez, respeitar regras e engajar-se em atividades estruturadas com colegas e adultos. São centrais para a inclusão em ambientes educacionais menos restritivos.",
  },
  {
    key: "Imitação motora", label: "Imitação motora", area: "motor", levels: [1, 2], specialty: "Terapia ABA e Psicomotricidade",
    definition: "A imitação motora é a reprodução de uma ação modelada por outra pessoa — movimentos grossos, finos, com objetos e sequências de ações. É um ponto de entrada para a aprendizagem de habilidades complexas, pois permite adquirir comportamentos novos sem extenso aprendizado por tentativa e erro.",
    recommendation: "aplicar a imitação de forma funcional em atividades acadêmicas, sociais e de autonomia, avançar para sequências motoras mais longas e usar a imitação como ferramenta de aprendizagem incidental em contextos naturais e de grupo",
    goal: "Consolidar a imitação motora generalizada, ampliando a reprodução de movimentos e sequências como via de aprendizagem de novas habilidades.",
  },
  {
    key: "Leitura", label: "Leitura", area: "academico", levels: [3], specialty: PEDAGOGIA,
    definition: "No VB-MAPP, a leitura é tratada como um conjunto de repertórios textuais e acadêmicos iniciais — atenção compartilhada a livros, discriminação visual de estímulos gráficos, nomeação de letras e leitura de palavras funcionais — avaliados como comportamentos observáveis sob controle de estímulos escritos.",
  },
  {
    key: "Escrita", label: "Escrita", area: "academico", levels: [3], specialty: PEDAGOGIA,
    definition: "No VB-MAPP, a escrita é um conjunto de repertórios verbais e motores que se desenvolvem gradualmente — imitar ações de escrita, copiar formas, letras e números e escrever o próprio nome — sob controle de estímulos visuais e, depois, verbais (ditado).",
  },
  {
    key: "Matemática", label: "Matemática", area: "academico", levels: [3], specialty: PEDAGOGIA,
    definition: "No VB-MAPP, a matemática é um conjunto distribuído de repertórios iniciais — identificar e nomear números, contar com correspondência termo a termo, comparar quantidades e medidas e relacionar numeral e quantidade — que emerge de pré-requisitos de linguagem, discriminação e seguimento de instruções.",
  },
];
