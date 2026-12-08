/**
 * Textos do relatório para os protocolos além do VB-MAPP, copiados de
 * docs/rascunho-textos-protocolos.md. Nada aqui é redigido por IA em tempo de execução.
 */
export type OtherDomainText = {
  /** `protocol_items.domain` sem a letra inicial do ABLLS-R. */
  name: string;
  /** Protocolo do AFLS: só entram os que tiveram item pontuado. */
  group?: string;
  definition: string;
  goal: string;
};

export type OtherProtocolText = {
  label: string;
  /** Nota máxima de cada item. */
  max: number;
  instrument: string;
  procedure: string;
  references: string[];
  domains: OtherDomainText[];
};

export const CFP_REFERENCE = "CONSELHO FEDERAL DE PSICOLOGIA. Resolução CFP nº 06/2019 — documentos escritos produzidos pela psicóloga no exercício profissional.";

export const OTHER_PROTOCOLS: Record<string, OtherProtocolText> = {
  meus_progressos: {
    label: "Meus Progressos",
    max: 2,
    instrument: "Meus Progressos: um currículo para o ensino de habilidades essenciais para crianças com TEA (Conceição, Conceição e Silva, 2025).",
    procedure:
      "As habilidades foram avaliadas por meio do checklist Meus Progressos, fundamentado na Análise do Comportamento Aplicada (ABA) e voltado a crianças de até 6 anos. O checklist organiza 200 passos hierárquicos em cinco grandes áreas (Comunicativas, Sociais, Motoras, Funcionais e Cognitivas) e 20 subáreas, com 10 passos cada. Cada passo é classificado como A (nunca ou raramente: até 1 em 5 oportunidades sem ajuda), B (com pouca frequência: 2 a 3 em 5), C (muito frequentemente: 4 a 5 em 5) ou NV (não verificado). O critério de domínio é o nível C.",
    references: [
      "CONCEIÇÃO, F. C. da; CONCEIÇÃO, M. E. C. da; SILVA, A. A. da. Meus Progressos: um currículo para o ensino de habilidades essenciais para crianças com TEA. 1. ed. Academia do Autismo, 2025. ISBN 978-65-5909-493-6.",
    ],
    domains: [
      { name: "Contato visual", definition: "Orientar o rosto e o olhar para outra pessoa quando chamada ou durante a interação.", goal: "Ampliar a duração e a frequência do olhar dirigido a pessoas, em diferentes distâncias e situações." },
      { name: "Comunicação alternativa", definition: "Comunicar-se por gestos, apontar e figuras ou fotos.", goal: "Estabelecer um meio funcional de fazer pedidos e expressar necessidades." },
      { name: "Linguagem expressiva", definition: "Produzir sons e palavras para pedir, nomear, completar e conversar.", goal: "Ampliar a produção verbal funcional e espontânea." },
      { name: "Linguagem receptiva", definition: "Compreender instruções e perguntas e identificar pessoas, figuras e objetos.", goal: "Ampliar a compreensão de instruções em sequência e de perguntas." },
      { name: "Resposta emocional", definition: "Identificar, nomear e regular emoções próprias e dos outros.", goal: "Favorecer o reconhecimento das emoções e respostas compatíveis com a situação." },
      { name: "Imitação", definition: "Reproduzir ações, sons e sequências demonstrados por outra pessoa.", goal: "Consolidar a imitação como via de aprendizagem." },
      { name: "Tolerância", definition: "Permanecer na atividade, esperar e lidar com frustrações.", goal: "Aumentar o tempo de permanência e de espera com menos apoio." },
      { name: "Brincar", definition: "Brincar de forma funcional, simbólica e compartilhada.", goal: "Ampliar o repertório de brincadeiras e a alternância de turnos." },
      { name: "Motor global", definition: "Sentar, subir, descer, pular e equilibrar-se.", goal: "Desenvolver equilíbrio e coordenação de grandes movimentos." },
      { name: "Motor fino", definition: "Usar mãos e dedos com precisão.", goal: "Aprimorar a preensão e a coordenação manual." },
      { name: "Interação com objetos", definition: "Manipular objetos de acordo com sua função.", goal: "Ampliar o uso funcional e variado de objetos." },
      { name: "Interação com bola", definition: "Rolar, lançar, receber e chutar bola, sozinho ou com parceiro.", goal: "Desenvolver coordenação e troca com parceiro em jogos com bola." },
      { name: "Higiene pessoal", definition: "Realizar cuidados de higiene.", goal: "Aumentar a independência nas rotinas de higiene." },
      { name: "Vestuário", definition: "Vestir e despir peças e calçados.", goal: "Aumentar a independência para vestir-se." },
      { name: "Uso do banheiro", definition: "Sinalizar a necessidade e usar o banheiro.", goal: "Estabelecer o uso independente do banheiro." },
      { name: "Alimentação", definition: "Alimentar-se e usar utensílios.", goal: "Aumentar a autonomia nas refeições." },
      { name: "Atenção conjunta", definition: "Compartilhar com o outro o foco em um objeto ou evento.", goal: "Ampliar respostas e iniciativas de atenção compartilhada." },
      { name: "Comportamento exploratório", definition: "Explorar materiais e o ambiente com interesse.", goal: "Ampliar a exploração variada e funcional." },
      { name: "Combinações", definition: "Parear, agrupar e relacionar estímulos.", goal: "Desenvolver discriminação e classificação." },
      { name: "Uso do lápis", definition: "Segurar o lápis, traçar, desenhar e iniciar a escrita.", goal: "Desenvolver o grafismo e a escrita do nome com modelo." },
    ],
  },
  esdm: {
    label: "ESDM",
    max: 2,
    instrument: "Roteiro estruturado nos moldes do Checklist Curricular do Modelo Denver de Intervenção Precoce (Rogers e Dawson).",
    procedure:
      "As habilidades foram observadas por meio de roteiro próprio estruturado nos moldes do Modelo Denver de Intervenção Precoce (Early Start Denver Model, ESDM), abordagem abrangente, desenvolvimentista e comportamental, voltada a crianças pequenas com autismo, aproximadamente de 12 a 48 meses. O roteiro organiza os itens em quatro níveis (12 a 18, 18 a 24, 24 a 36 e 36 a 48 meses) e por domínio. Cada item é registrado como “ainda não” (0), “emergente ou inconsistente” (1) ou “consistente” (2). A observação ocorre em atividades lúdicas e rotinas compartilhadas. O roteiro não substitui a aplicação do checklist original por profissional capacitado no modelo.",
    references: [
      "ROGERS, S. J.; DAWSON, G. Early Start Denver Model for Young Children with Autism: Promoting Language, Learning, and Engagement. New York: Guilford Press, 2010.",
      "ROGERS, S. J.; DAWSON, G. Checklist Curriculum do Modelo Denver de Intervenção Precoce para Crianças Pequenas com Autismo. Lisboa: Lidel, 2014. ISBN 978-989-752-062-4.",
      "DAWSON, G. et al. Randomized, controlled trial of an intervention for toddlers with autism: the Early Start Denver Model. Pediatrics, v. 125, n. 1, p. e17-e23, 2010. DOI 10.1542/peds.2009-0958.",
    ],
    domains: [
      { name: "Comunicação receptiva", definition: "Compreender o nome, gestos, palavras e instruções.", goal: "Ampliar a compreensão da linguagem em rotinas e brincadeiras." },
      { name: "Comunicação expressiva", definition: "Comunicar-se por gestos, sons, palavras e frases.", goal: "Ampliar a iniciativa e a variedade de funções comunicativas." },
      { name: "Atenção conjunta", definition: "Alternar o olhar e compartilhar o interesse com o adulto.", goal: "Ampliar respostas e iniciativas de atenção compartilhada." },
      { name: "Habilidades sociais", definition: "Aceitar, buscar e manter a interação com adultos e pares.", goal: "Aumentar o engajamento e a reciprocidade social." },
      { name: "Imitação", definition: "Reproduzir ações, gestos e sons.", goal: "Consolidar a imitação como via de aprendizagem." },
      { name: "Cognição", definition: "Resolver problemas, parear, classificar e compreender conceitos.", goal: "Ampliar as habilidades de raciocínio e os conceitos iniciais." },
      { name: "Brincar", definition: "Explorar, usar funcionalmente e brincar de faz de conta.", goal: "Ampliar a complexidade e a flexibilidade do brincar." },
      { name: "Motricidade fina", definition: "Manipular objetos com precisão.", goal: "Aprimorar a coordenação manual." },
      { name: "Motricidade grossa", definition: "Controlar postura, equilíbrio e deslocamento.", goal: "Desenvolver a coordenação global." },
      { name: "Comportamento", definition: "Permanecer, transitar entre atividades e responder a limites.", goal: "Favorecer a regulação e a participação nas atividades." },
      { name: "Independência pessoal", definition: "Alimentar-se, vestir-se e cuidar de si.", goal: "Aumentar a autonomia nas rotinas diárias." },
    ],
  },
  ablls_r: {
    label: "ABLLS-R",
    max: 4,
    instrument: "Roteiro estruturado nos moldes do ABLLS-R, Assessment of Basic Language and Learning Skills, Revised (Partington).",
    procedure:
      "As habilidades foram avaliadas por meio de roteiro próprio estruturado nos moldes do ABLLS-R, instrumento de avaliação, guia curricular e acompanhamento de habilidades de linguagem e aprendizagem, cuja análise da linguagem expressiva se apoia no comportamento verbal de B. F. Skinner (1957). O instrumento original reúne 544 habilidades em 25 áreas, ordenadas das mais simples às mais complexas. O roteiro da clínica utiliza uma seleção própria de 8 itens por área, pontuados de 0 (ausente) a 4 (independente), e não substitui a aplicação do instrumento original.",
    references: [
      "PARTINGTON, J. W. The Assessment of Basic Language and Learning Skills, Revised (ABLLS-R). Pleasant Hill, CA: Behavior Analysts, 2006.",
      "SKINNER, B. F. Verbal Behavior. New York: Appleton-Century-Crofts, 1957.",
    ],
    domains: [
      { name: "Cooperação e efetividade de reforçadores", definition: "Aceitar a interação e responder motivada por reforçadores.", goal: "Estabelecer cooperação e ampliar os reforçadores." },
      { name: "Desempenho visual", definition: "Encaixar, parear e completar padrões.", goal: "Ampliar a discriminação visual." },
      { name: "Linguagem receptiva", definition: "Compreender palavras e instruções.", goal: "Ampliar a compreensão verbal." },
      { name: "Imitação motora", definition: "Reproduzir movimentos e ações.", goal: "Consolidar a imitação generalizada." },
      { name: "Imitação vocal", definition: "Repetir sons e palavras.", goal: "Ampliar o repertório de repetição vocal." },
      { name: "Pedidos (mandos)", definition: "Solicitar itens, ações e informações.", goal: "Ampliar pedidos espontâneos." },
      { name: "Nomeação (tatos)", definition: "Nomear objetos, ações e características.", goal: "Ampliar o vocabulário de nomeação." },
      { name: "Intraverbais", definition: "Responder a perguntas e completar frases.", goal: "Desenvolver a conversação." },
      { name: "Vocalizações espontâneas", definition: "Produzir sons e falas sem solicitação.", goal: "Aumentar a frequência e a variedade das vocalizações." },
      { name: "Sintaxe e gramática", definition: "Combinar palavras em frases.", goal: "Ampliar a extensão e a organização das frases." },
      { name: "Brincar e lazer", definition: "Brincar de forma apropriada e manter-se na atividade.", goal: "Ampliar o brincar independente." },
      { name: "Interação social", definition: "Responder e iniciar interações.", goal: "Aumentar a reciprocidade social." },
      { name: "Instrução em grupo", definition: "Aprender em situações coletivas.", goal: "Favorecer a aprendizagem em grupo." },
      { name: "Rotinas de sala de aula", definition: "Seguir a rotina escolar.", goal: "Aumentar a independência nas rotinas." },
      { name: "Generalização de respostas", definition: "Usar a habilidade com outras pessoas, materiais e lugares.", goal: "Garantir o uso das habilidades em contextos variados." },
      { name: "Leitura", definition: "Reconhecer letras e palavras.", goal: "Desenvolver repertórios iniciais de leitura." },
      { name: "Matemática", definition: "Contar e relacionar número e quantidade.", goal: "Desenvolver conceitos numéricos iniciais." },
      { name: "Escrita", definition: "Traçar, copiar e escrever.", goal: "Desenvolver o grafismo e a escrita." },
      { name: "Soletração", definition: "Relacionar sons e letras e soletrar.", goal: "Desenvolver a soletração." },
      { name: "Vestir-se", definition: "Vestir e despir-se.", goal: "Aumentar a independência para vestir-se." },
      { name: "Alimentação", definition: "Alimentar-se com autonomia.", goal: "Aumentar a autonomia nas refeições." },
      { name: "Higiene pessoal", definition: "Realizar cuidados de higiene.", goal: "Aumentar a independência na higiene." },
      { name: "Uso do banheiro", definition: "Usar o banheiro.", goal: "Estabelecer o uso independente." },
      { name: "Motricidade grossa", definition: "Andar, correr, pular e manejar bola.", goal: "Desenvolver a coordenação global." },
      { name: "Motricidade fina", definition: "Usar mãos e dedos com precisão.", goal: "Aprimorar a coordenação manual." },
    ],
  },
  afls: {
    label: "AFLS",
    max: 4,
    instrument: "Roteiro estruturado nos moldes do AFLS, Assessment of Functional Living Skills (Partington e Mueller).",
    procedure:
      "As habilidades funcionais foram avaliadas por meio de roteiro próprio estruturado nos moldes do AFLS, avaliação referenciada a critério de habilidades essenciais à independência em casa, na escola, na comunidade e no trabalho. O instrumento original é organizado em seis protocolos (habilidades básicas de vida, domésticas, participação na comunidade, escolares, vocacionais e vida independente), que podem ser aplicados isoladamente ou em conjunto. O roteiro da clínica utiliza uma seleção própria de 4 itens por área, pontuados de 0 (ausente) a 4 (independente), e não substitui a aplicação dos protocolos originais.",
    references: [
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: Basic Living Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2012.",
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: Home Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2012.",
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: Community Participation Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2012.",
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: School Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2013.",
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: Vocational Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2015.",
      "PARTINGTON, J. W.; MUELLER, M. M. The Assessment of Functional Living Skills: Independent Living Skills Assessment Protocol. Behavior Analysts / Stimulus Publications, 2015.",
    ],
    domains: [
      { name: "Autogerenciamento", group: "Habilidades básicas de vida", definition: "Esperar e regular o próprio comportamento.", goal: "Aumentar a espera e o autocontrole." },
      { name: "Comunicação básica", group: "Habilidades básicas de vida", definition: "Pedir itens e ajuda.", goal: "Garantir comunicação funcional das necessidades." },
      { name: "Vestir-se", group: "Habilidades básicas de vida", definition: "Vestir e despir-se.", goal: "Aumentar a independência para vestir-se." },
      { name: "Uso do banheiro", group: "Habilidades básicas de vida", definition: "Sinalizar e usar o banheiro.", goal: "Estabelecer o uso independente." },
      { name: "Higiene", group: "Habilidades básicas de vida", definition: "Lavar mãos e cuidar do corpo.", goal: "Aumentar a autonomia na higiene." },
      { name: "Banho", group: "Habilidades básicas de vida", definition: "Tomar banho com segurança.", goal: "Aumentar a independência no banho." },
      { name: "Saúde/segurança/primeiros socorros", group: "Habilidades básicas de vida", definition: "Reconhecer perigos e pedir ajuda.", goal: "Desenvolver comportamentos de proteção." },
      { name: "Rotinas noturnas", group: "Habilidades básicas de vida", definition: "Preparar-se para dormir.", goal: "Estabelecer a rotina noturna com menos ajuda." },
      { name: "Roupas e lavanderia", group: "Habilidades domésticas", definition: "Cuidar das próprias roupas.", goal: "Aumentar a participação no cuidado das roupas." },
      { name: "Limpeza e tarefas", group: "Habilidades domésticas", definition: "Guardar e limpar.", goal: "Desenvolver participação nas tarefas da casa." },
      { name: "Mecânica doméstica", group: "Habilidades domésticas", definition: "Operar aparelhos e itens da casa.", goal: "Usar equipamentos simples com segurança." },
      { name: "Lazer", group: "Habilidades domésticas", definition: "Escolher e manter atividades de lazer.", goal: "Ampliar o lazer independente." },
      { name: "Refeições em casa", group: "Habilidades domésticas", definition: "Participar das refeições.", goal: "Aumentar a autonomia à mesa." },
      { name: "Louça", group: "Habilidades domésticas", definition: "Cuidar da própria louça.", goal: "Estabelecer a rotina de cuidado com a louça." },
      { name: "Cozinha", group: "Habilidades domésticas", definition: "Localizar e guardar alimentos e utensílios.", goal: "Usar a cozinha com segurança." },
      { name: "Cozinhar", group: "Habilidades domésticas", definition: "Preparar alimentos simples.", goal: "Desenvolver o preparo independente de lanches." },
      { name: "Mobilidade básica", group: "Participação na comunidade", definition: "Deslocar-se com segurança junto ao adulto.", goal: "Garantir deslocamento seguro." },
      { name: "Conhecimento da comunidade", group: "Participação na comunidade", definition: "Identificar locais e suas funções.", goal: "Ampliar o conhecimento do entorno." },
      { name: "Compras", group: "Participação na comunidade", definition: "Participar de compras.", goal: "Aumentar a participação em compras." },
      { name: "Refeições em público", group: "Participação na comunidade", definition: "Comportar-se em locais de alimentação.", goal: "Participar de refeições fora de casa." },
      { name: "Dinheiro", group: "Participação na comunidade", definition: "Reconhecer e usar dinheiro.", goal: "Desenvolver o uso inicial do dinheiro." },
      { name: "Telefone", group: "Participação na comunidade", definition: "Atender e fazer chamadas.", goal: "Usar o telefone para se comunicar." },
      { name: "Tempo", group: "Participação na comunidade", definition: "Compreender horários e momentos do dia.", goal: "Orientar-se no tempo nas rotinas." },
      { name: "Consciência social e boas maneiras", group: "Participação na comunidade", definition: "Seguir convenções sociais em público.", goal: "Ampliar comportamentos sociais esperados." },
      { name: "Mecânica de sala de aula", group: "Habilidades escolares", definition: "Organizar-se e cuidar dos materiais.", goal: "Aumentar a independência em sala." },
      { name: "Refeições na escola", group: "Habilidades escolares", definition: "Alimentar-se no contexto escolar.", goal: "Participar do lanche com autonomia." },
      { name: "Habilidades sociais", group: "Habilidades escolares", definition: "Responder e interagir com colegas.", goal: "Ampliar a interação com pares." },
      { name: "Tecnologia", group: "Habilidades escolares", definition: "Usar computador ou tablet.", goal: "Usar recursos digitais com autonomia." },
      { name: "Conhecimentos gerais", group: "Habilidades escolares", definition: "Informar dados pessoais e fatos básicos.", goal: "Ampliar o conhecimento pessoal e geral." },
      { name: "Acadêmicos básicos", group: "Habilidades escolares", definition: "Ler e escrever no nível inicial.", goal: "Desenvolver os repertórios acadêmicos básicos." },
      { name: "Acadêmicos aplicados", group: "Habilidades escolares", definition: "Usar leitura e números no dia a dia.", goal: "Aplicar o aprendizado em situações reais." },
      { name: "Preparação para o trabalho", group: "Habilidades vocacionais", definition: "Reconhecer interesses e preparar-se.", goal: "Identificar interesses e tarefas possíveis." },
      { name: "Rotina de trabalho", group: "Habilidades vocacionais", definition: "Cumprir horários e rotinas.", goal: "Seguir a rotina com menos supervisão." },
      { name: "Tarefas ocupacionais", group: "Habilidades vocacionais", definition: "Executar tarefas com continuidade.", goal: "Aumentar o tempo e a qualidade na tarefa." },
      { name: "Interação no trabalho", group: "Habilidades vocacionais", definition: "Relacionar-se com colegas e supervisores.", goal: "Desenvolver a interação adequada ao trabalho." },
      { name: "Segurança no trabalho", group: "Habilidades vocacionais", definition: "Seguir normas e usar proteção.", goal: "Trabalhar com segurança." },
      { name: "Autocuidado", group: "Vida independente", definition: "Manter a higiene sem lembretes.", goal: "Consolidar o autocuidado." },
      { name: "Organização", group: "Vida independente", definition: "Manter o espaço pessoal organizado.", goal: "Sustentar a organização ao longo da semana." },
      { name: "Manutenção e limpeza", group: "Vida independente", definition: "Limpar os ambientes.", goal: "Cumprir a limpeza periódica." },
      { name: "Reparos", group: "Vida independente", definition: "Fazer trocas e consertos simples.", goal: "Resolver pequenos reparos com segurança." },
      { name: "Utensílios de cozinha", group: "Vida independente", definition: "Usar equipamentos de cozinha.", goal: "Usar eletrodomésticos com segurança." },
      { name: "Planejamento de refeições", group: "Vida independente", definition: "Planejar refeições.", goal: "Montar refeições equilibradas." },
      { name: "Compras independentes", group: "Vida independente", definition: "Comprar com lista e orçamento.", goal: "Fazer compras com autonomia." },
      { name: "Gestão do dinheiro", group: "Vida independente", definition: "Guardar e controlar dinheiro.", goal: "Administrar o próprio dinheiro." },
      { name: "Gestão pessoal", group: "Vida independente", definition: "Cuidar de documentos e compromissos.", goal: "Gerir assuntos pessoais." },
      { name: "Transporte", group: "Vida independente", definition: "Usar transporte público.", goal: "Deslocar-se com independência." },
      { name: "Deslocamento na comunidade", group: "Vida independente", definition: "Percorrer rotas até destinos.", goal: "Ampliar os trajetos independentes." },
      { name: "Segurança", group: "Vida independente", definition: "Proteger a casa e a si.", goal: "Manter rotinas de segurança." },
      { name: "Resolução de problemas", group: "Vida independente", definition: "Identificar e resolver imprevistos.", goal: "Agir diante de problemas do dia a dia." },
      { name: "Interações sociais", group: "Vida independente", definition: "Manter conversas e relações.", goal: "Ampliar as relações sociais." },
      { name: "Convivência com outros", group: "Vida independente", definition: "Respeitar quem divide a casa.", goal: "Conviver com respeito a espaços e pertences." },
    ],
  },
};
