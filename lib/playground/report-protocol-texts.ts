/**
 * Textos fixos do relatório de avaliação inicial. Referência bibliográfica e
 * "como ler" são escritos aqui, nunca pela IA (IA inventa citação).
 */
export const METHOD_NAME = "Método FaçaAmigos (Avaliação em ambiente natural)";

export const CONFIDENTIAL_NOTICE = "Documento confidencial, destinado à família ou responsável legal.";

export type ProtocolReportTexts = {
  fullName: string;
  intro: string;
  references: string[];
  /** O que cada área observa, em linguagem de família. Chave = protocol_items.domain. */
  areas: Record<string, string>;
};

const GENERAL_REFERENCES = [
  "SKINNER, B. F. Verbal Behavior. New York: Appleton-Century-Crofts, 1957.",
  "COOPER, J. O.; HERON, T. E.; HEWARD, W. L. Applied Behavior Analysis. 3. ed. Hoboken: Pearson, 2020.",
  "AMERICAN PSYCHIATRIC ASSOCIATION. Manual diagnóstico e estatístico de transtornos mentais: DSM-5-TR. Porto Alegre: Artmed, 2023.",
  "CONSELHO FEDERAL DE PSICOLOGIA. Resolução CFP nº 06/2019: elaboração de documentos escritos produzidos pela(o) psicóloga(o).",
];

const LRFFC = "Achar algo pela função ou característica";

const TEXTS: Record<string, ProtocolReportTexts> = {
  vbmapp: {
    fullName: "VB-MAPP (Verbal Behavior Milestones Assessment and Placement Program)",
    intro:
      "O VB-MAPP acompanha os marcos de comunicação, brincar, aprendizagem e convívio esperados até os 4 anos. Cada área reúne habilidades observáveis, e cada habilidade recebe uma de três respostas.",
    references: [
      "SUNDBERG, M. L. VB-MAPP: Verbal Behavior Milestones Assessment and Placement Program. Concord: AVB Press, 2008.",
      ...GENERAL_REFERENCES,
    ],
    areas: {
      "Mando": "Pedir o que quer",
      "Tato": "Nomear o que vê",
      "Resposta de ouvinte": "Entender o que é dito",
      "Percepção visual e pareamento": "Encaixar, combinar, montar",
      "Brincar independente": "Brincar sozinho com propósito",
      "Comportamento social e brincar social": "Interagir e brincar com outras crianças",
      "Imitação motora": "Copiar gestos e ações",
      "Ecoico": "Repetir sons e palavras",
      "Vocalização espontânea": "Produzir sons por conta própria",
      "Resposta de ouvinte por função/característica/classe (LRFFC)": LRFFC,
      "LRFFC": LRFFC,
      "Intraverbal": "Responder perguntas e conversar",
      "Comportamento em grupo": "Participar de atividades em grupo",
      "Estrutura linguística": "Montar frases",
      "Leitura": "Reconhecer letras e palavras",
      "Escrita": "Traçar e escrever",
      "Matemática": "Contar e comparar quantidades",
    },
  },
};

/** Protocolo sem textos próprios (ex.: Meus Progressos, ainda não cadastrado) usa o genérico. */
export function protocolReportTexts(protocolName: string, displayName: string): ProtocolReportTexts {
  return (
    TEXTS[protocolName] ?? {
      fullName: displayName,
      intro: `O ${displayName} reúne habilidades observáveis, organizadas por área. Cada habilidade recebe uma resposta.`,
      references: GENERAL_REFERENCES,
      areas: {},
    }
  );
}
