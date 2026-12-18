// Texto do Contrato de Prestação de Serviços (paciente particular). PURO: sem
// import com alias, roda em `node --test` (tests/service-contract-pure.test.ts).
// Dado que a clínica não tem (CPF, RG, cidade) vira linha em branco para
// preencher à mão: o contrato nunca inventa dado.

export type ContractInput = {
  clinic: { nome: string; razaoSocial: string | null; cnpj: string | null; endereco: string | null; cidade: string | null };
  patient: { nome: string; cpf: string | null };
  /** Quem assina e paga: o responsável financeiro; sem responsável, o próprio paciente. */
  payer: { nome: string; cpf: string | null; rg: string | null; relacao: string | null; email?: string | null; telefone?: string | null; endereco?: string | null } | null;
  servico: { nome: string; oneOff: boolean; sessoes: number; valor: number; diaVencimento: number; inicio: string };
};

export type Clause = { title: string; paragraphs: string[] };

export const BLANK = "______________________";

const digitos = (v: string) => v.replace(/\D/g, "");

/** 11 dígitos viram 000.000.000-00; outro formato fica como foi digitado. */
export const cpfBr = (v: string | null | undefined) => {
  const d = digitos(v ?? "");
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : (v ?? "").trim();
};

/** Linha única de endereço; vazia se o cadastro não tem nada. */
export function enderecoBr(a: { logradouro?: string | null; numero?: string | null; complemento?: string | null; bairro?: string | null; cidade?: string | null; uf?: string | null; cep?: string | null }): string {
  const rua = [a.logradouro, a.numero].filter((x) => x?.trim()).join(", ");
  const cidade = [a.cidade, a.uf].filter((x) => x?.trim()).join("/");
  return [rua, a.complemento, a.bairro, cidade, a.cep ? `CEP ${a.cep}` : null].filter((x) => x && String(x).trim()).join(", ");
}

export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const orBlank = (v: string | null | undefined) => (v && v.trim() ? v : BLANK);

export function buildClauses(i: ContractInput): Clause[] {
  const { servico: s } = i;
  const objeto = s.oneOff
    ? [
        `O presente contrato tem por objeto a realização de ${s.nome} em ${i.patient.nome}, compreendendo: entrevista inicial com a família; sessões de testagem com instrumentos padronizados; avaliação de atenção, memória, linguagem e funções executivas; escuta da escola, quando necessário; laudo neuropsicológico completo; e devolutiva com a família e orientações.`,
        "A avaliação é realizada por psicóloga especialista em neuropsicologia.",
      ]
    : [
        `O presente contrato tem por objeto a prestação de serviços terapêuticos a ${i.patient.nome} no modelo particular, conforme o pacote contratado (${s.nome}), com ${s.sessoes} ${s.sessoes === 1 ? "sessão" : "sessões"} por mês.`,
        "As terapias do pacote podem ser combinadas entre as especialidades oferecidas pela CONTRATADA. A avaliação inicial conta como 1 sessão e cada bloco de Treino ABA conta como 3 sessões.",
      ];
  const pagamento = s.oneOff
    ? [
        `Pela ${s.nome}, o CONTRATANTE pagará à CONTRATADA o valor fechado de ${brl(s.valor)}, em parcela única ou parcelado em até 3x no cartão, conforme combinado na recepção.`,
        "O valor não inclui outros atendimentos, que dependem de contratação própria.",
      ]
    : [
        `Pelo pacote contratado, o CONTRATANTE pagará à CONTRATADA a mensalidade de ${brl(s.valor)}, com vencimento todo dia ${s.diaVencimento} de cada mês.`,
        "O valor do pacote é o mesmo para qualquer terapia escolhida. Sessões não utilizadas no mês não são acumuladas para o mês seguinte.",
      ];
  return [
    { title: "Cláusula 1ª — Do objeto", paragraphs: objeto },
    { title: "Cláusula 2ª — Do valor e do pagamento", paragraphs: pagamento },
    {
      title: "Cláusula 3ª — Da vigência",
      paragraphs: s.oneOff
        ? [`O contrato vale a partir de ${dataBr(s.inicio)} e termina com a entrega do laudo e a devolutiva à família.`]
        : [`O contrato vale a partir de ${dataBr(s.inicio)}, por prazo indeterminado, podendo ser encerrado por qualquer das partes mediante aviso prévio por escrito, sem multa, ficando devidos os valores das sessões já realizadas e do mês em curso.`],
    },
    {
      title: "Cláusula 4ª — Das sessões, faltas e remarcações",
      paragraphs: [
        "Os horários são combinados com a recepção. Faltas e remarcações devem ser comunicadas com a maior antecedência possível pelos canais oficiais da CONTRATADA.",
        "A sessão não realizada por ausência sem aviso prévio poderá ser considerada como realizada para fins de cobrança, salvo acordo diferente com a coordenação.",
      ],
    },
    {
      title: "Cláusula 5ª — Das obrigações das partes",
      paragraphs: [
        "A CONTRATADA se compromete a prestar os serviços com equipe qualificada, seguindo os protocolos técnicos e éticos de cada profissão, e a manter o sigilo das informações do paciente.",
        "O CONTRATANTE se compromete a fornecer informações verdadeiras sobre o paciente, a comparecer às sessões e às devolutivas e a pagar nos prazos combinados.",
        "O serviço é de meio, não de resultado: a CONTRATADA não garante cura ou resultado específico, e sim o melhor esforço técnico no cuidado.",
      ],
    },
    {
      title: "Cláusula 6ª — Da proteção de dados (LGPD)",
      paragraphs: [
        "Os dados pessoais e de saúde do paciente são tratados pela CONTRATADA somente para a prestação dos serviços, o cumprimento de obrigações legais e a cobrança, nos termos da Lei nº 13.709/2018 (LGPD), com acesso restrito à equipe envolvida.",
      ],
    },
    {
      title: "Cláusula 7ª — Do foro",
      paragraphs: [`As partes elegem o foro da comarca de ${orBlank(i.clinic.cidade)} para resolver questões deste contrato.`],
    },
  ];
}
