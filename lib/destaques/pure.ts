// Regras puras dos Destaques da equipe. Pesos, metas, prazos e mínimos vêm sempre da configuração do gestor
// (tabelas recognition_*); aqui só existem o nome das métricas e a conta.

export type Grupo = "supervisao" | "recepcao" | "terapeuta" | "faturamento";
export type MetricaKey =
  | "pts" | "cadastro"
  | "resposta" | "confirmacao" | "renovacao" | "documentos" | "motivo"
  | "evolucao" | "metas_sessao" | "sem_cancelamento"
  | "sem_glosa" | "lote_no_prazo";

export const GRUPOS: { key: Grupo; label: string }[] = [
  { key: "supervisao", label: "Supervisão" },
  { key: "recepcao", label: "Recepção" },
  { key: "terapeuta", label: "Terapeutas" },
  { key: "faturamento", label: "Faturamento" },
];
export const nomeDoGrupo = (g: Grupo) => GRUPOS.find((x) => x.key === g)!.label;

const GRUPO_DO_PAPEL: Record<string, Grupo> = {
  supervisor: "supervisao",
  recepcao: "recepcao",
  terapeuta: "terapeuta",
  faturamento: "faturamento",
};
export const grupoDoPapel = (papel: string): Grupo | null => GRUPO_DO_PAPEL[papel] ?? null;

const plural = (n: number, um: string, muitos: string) => `${n} ${n === 1 ? um : muitos}`;

/**
 * `prazo`: rótulo do campo de prazo na configuração; ausente quando a métrica não tem prazo.
 * `area`: o sistema não registra quem fez, então o número da área vale para quem trabalha nela.
 */
export const METRICAS: Record<MetricaKey, { label: string; prazo?: string; area?: true; frase: (limite: number | null) => string }> = {
  resposta: {
    label: "Responder à família que pediu atendente",
    prazo: "horas de funcionamento",
    frase: (l) => `das famílias que pediram atendente respondidas em até ${plural(l ?? 0, "hora", "horas")}`,
  },
  confirmacao: { label: "Confirmar a sessão até a véspera", area: true, frase: () => "das sessões confirmadas até a véspera" },
  renovacao: {
    label: "Pedir a renovação da guia antes de vencer",
    prazo: "dias antes",
    area: true,
    frase: (l) => `das guias com renovação pedida até ${plural(l ?? 0, "dia", "dias")} antes de vencer`,
  },
  documentos: { label: "Documentos completos antes da 1ª sessão", area: true, frase: () => "das crianças novas com documentos completos antes da 1ª sessão" },
  motivo: { label: "Registrar o motivo de falta ou cancelamento", area: true, frase: () => "das faltas e cancelamentos com motivo registrado" },
  pts: {
    label: "Aprovar o PTS depois da avaliação",
    prazo: "dias",
    frase: (l) => `dos PTS aprovados em até ${plural(l ?? 0, "dia", "dias")} da avaliação`,
  },
  cadastro: {
    label: "Validar o pré-cadastro",
    prazo: "dias de funcionamento",
    frase: (l) => `dos pré-cadastros validados em até ${plural(l ?? 0, "dia de funcionamento", "dias de funcionamento")}`,
  },
  evolucao: {
    label: "Registrar a evolução da sessão",
    prazo: "horas",
    frase: (l) => `das evoluções registradas em até ${plural(l ?? 0, "hora", "horas")}`,
  },
  metas_sessao: { label: "Registrar as metas trabalhadas na sessão", frase: () => "das sessões com metas trabalhadas registradas" },
  sem_cancelamento: {
    label: "Não cancelar em cima da hora",
    prazo: "horas de antecedência",
    frase: (l) => `das sessões sem cancelamento do terapeuta a menos de ${plural(l ?? 0, "hora", "horas")}`,
  },
  sem_glosa: { label: "Itens faturados sem glosa", area: true, frase: () => "dos itens faturados sem glosa" },
  lote_no_prazo: {
    label: "Enviar o lote do mês anterior",
    prazo: "dias do mês",
    area: true,
    frase: (l) => `dos lotes enviados nos primeiros ${plural(l ?? 0, "dia", "dias")} do mês`,
  },
};
export const ehMetrica = (k: string): k is MetricaKey => Object.hasOwn(METRICAS, k);

export interface Metrica { key: MetricaKey; grupo: Grupo; ativa: boolean; peso: number; meta: number; prazo: number | null }
export interface Medida { key: MetricaKey; pessoaId: string | null; certas: number; total: number }
/** Quem participa. Login somado a outro (contaComo) não aparece como pessoa: suas tarefas vão para o principal. */
export interface Pessoa { id: string; nome: string; grupo: Grupo; contaComo: string | null }
export interface Item { key: MetricaKey; certas: number; total: number; pct: number; meta: number; prazo: number | null }
export interface Resultado { id: string; nome: string; pontos: number | null; tarefas: number; itens: Item[]; posicao: number | null }
export interface Destaque { grupo: Grupo; pessoaId: string; nome: string; tipo: "destaque" | "meta"; motivo: string }
export interface GrupoApurado { grupo: Grupo; pessoas: Resultado[]; concorrendo: number; destaques: Destaque[] }

const uma = (n: number) => Math.round(n * 10) / 10;

function pontuar(itens: Item[], metricas: Metrica[]): number | null {
  const comPeso = itens.map((i) => ({ i, peso: metricas.find((m) => m.key === i.key)!.peso }));
  const soma = comPeso.reduce((s, x) => s + x.peso, 0);
  if (soma <= 0) return null;
  // Métrica sem tarefa no mês não está em `itens`: o peso dela se redistribui entre as outras.
  return uma(comPeso.reduce((s, { i, peso }) => s + (peso * Math.min(100, (i.pct / i.meta) * 100)) / soma, 0));
}

function motivoDe(itens: Item[]): string {
  const melhor = [...itens].sort((a, b) => b.pct / b.meta - a.pct / a.meta || b.total - a.total)[0];
  return melhor ? `${Math.round(melhor.pct)}% ${METRICAS[melhor.key].frase(melhor.prazo)}` : "";
}

/**
 * Nota de 0 a 100 por pessoa, dentro da própria função. Só concorre quem fez `minTarefas`. Com duas ou mais
 * pessoas concorrendo, a maior nota é destaque se chegar a `minPontos` (empate premia todos). Com uma só não
 * há disputa: ela aparece como "meta atingida" se cumprir todas as metas.
 */
export function apurar({ metricas, medidas, pessoas, acessos, minTarefas, minPontos }: {
  metricas: Metrica[]; medidas: Medida[]; pessoas: Pessoa[]; acessos: string[]; minTarefas: number; minPontos: number;
}): GrupoApurado[] {
  const principal = new Map(pessoas.map((p) => [p.id, p.contaComo ?? p.id]));
  const ativos = new Set(acessos.map((id) => principal.get(id)));

  return GRUPOS.map(({ key: grupo }) => {
    const ativas = metricas.filter((m) => m.grupo === grupo && m.ativa && m.peso > 0);
    const resultados: Resultado[] = pessoas.filter((p) => p.grupo === grupo && !p.contaComo).map((p) => {
      const itens = ativas.flatMap((m): Item[] => {
        const minhas = medidas.filter((x) => x.key === m.key
          && (METRICAS[m.key].area ? x.pessoaId === null && ativos.has(p.id) : x.pessoaId !== null && principal.get(x.pessoaId) === p.id));
        const total = minhas.reduce((s, x) => s + x.total, 0);
        const certas = minhas.reduce((s, x) => s + x.certas, 0);
        return total > 0 ? [{ key: m.key, certas, total, pct: (certas / total) * 100, meta: m.meta, prazo: m.prazo }] : [];
      });
      // Na supervisão e na recepção cada métrica é uma tarefa diferente; nas outras funções são visões da mesma sessão ou item.
      const totais = itens.map((i) => i.total);
      const tarefas = grupo === "supervisao" || grupo === "recepcao" ? totais.reduce((a, b) => a + b, 0) : Math.max(0, ...totais);
      return { id: p.id, nome: p.nome, pontos: pontuar(itens, ativas), tarefas, itens, posicao: null };
    });

    const aptos = resultados.filter((r) => r.pontos !== null && r.tarefas >= minTarefas);
    for (const r of aptos) r.posicao = 1 + aptos.filter((o) => o.pontos! > r.pontos!).length;

    const eleitos = aptos.length >= 2
      ? aptos.filter((r) => r.posicao === 1 && r.pontos! >= minPontos)
      : aptos.filter((r) => r.itens.every((i) => i.pct >= i.meta));
    const tipo = aptos.length >= 2 ? "destaque" as const : "meta" as const;

    return {
      grupo,
      concorrendo: aptos.length,
      pessoas: resultados.sort((a, b) =>
        (a.posicao ?? Infinity) - (b.posicao ?? Infinity) || (b.pontos ?? -1) - (a.pontos ?? -1) || a.nome.localeCompare(b.nome, "pt-BR")),
      destaques: eleitos.map((r) => ({ grupo, pessoaId: r.id, nome: r.nome, tipo, motivo: motivoDe(r.itens) })),
    };
  });
}

// ------------------------------------------------------------ badges

export type MarcoKey = `trilha_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type BadgeKey = MetricaKey | "destaque" | "constancia" | MarcoKey;
export interface Badge { key: BadgeKey; ativo: boolean; meses: number }

/** Nome de cada badge; a arte está em public/brand/badges/<key>.svg. `grupo` ausente = vale para todas as funções. */
export const BADGES: Record<BadgeKey, { nome: string; grupo?: Grupo }> = {
  resposta: { nome: "Resposta Rápida", grupo: "recepcao" },
  confirmacao: { nome: "Tudo Confirmado", grupo: "recepcao" },
  renovacao: { nome: "Guia Renovada", grupo: "recepcao" },
  documentos: { nome: "Pasta Completa", grupo: "recepcao" },
  motivo: { nome: "Motivo Claro", grupo: "recepcao" },
  pts: { nome: "Plano em Dia", grupo: "supervisao" },
  cadastro: { nome: "Boas-vindas", grupo: "supervisao" },
  evolucao: { nome: "Registro em Dia", grupo: "terapeuta" },
  metas_sessao: { nome: "Na Mira", grupo: "terapeuta" },
  sem_cancelamento: { nome: "Presença Certa", grupo: "terapeuta" },
  sem_glosa: { nome: "Sem Glosa", grupo: "faturamento" },
  lote_no_prazo: { nome: "Lote no Prazo", grupo: "faturamento" },
  destaque: { nome: "Destaque do Mês" },
  constancia: { nome: "Constância" },
  trilha_1: { nome: "Primeiro Passo" },
  trilha_2: { nome: "Bússola" },
  trilha_3: { nome: "Ponte" },
  trilha_4: { nome: "Acampamento" },
  trilha_5: { nome: "Travessia" },
  trilha_6: { nome: "Subida" },
  trilha_7: { nome: "Cume" },
  trilha_8: { nome: "Estrela-Guia" },
};
export const BADGE_KEYS = Object.keys(BADGES) as BadgeKey[];
/** Marco da trilha de 2 anos: conta os meses bons da própria pessoa, a partir de quando ela começa. */
export const ehMarco = (k: BadgeKey): k is MarcoKey => k.startsWith("trilha_");
export const ehBadge = (k: string): k is BadgeKey => Object.hasOwn(BADGES, k);

/** O que fazer para ganhar, com o número de meses que o gestor definiu. */
export function criterioDoBadge(key: BadgeKey, meses: number): string {
  if (key === "destaque") return `Estar nos destaques em ${plural(meses, "mês", "meses")}`;
  if (key === "constancia") return `Estar nos destaques por ${plural(meses, "mês", "meses seguidos")}`;
  if (ehMarco(key)) return plural(meses, "mês bom", "meses bons");
  return `Bater a meta de "${METRICAS[key].label}" em ${plural(meses, "mês", "meses")}`;
}

// ------------------------------------------------------------ mês

/** Próximo marco da trilha e quantos meses bons faltam; null quando a trilha acabou. */
export function proximoMarco(badges: (Badge & { mes: string | null })[], mesesBons: number): { key: BadgeKey; faltam: number } | null {
  const b = badges.find((x) => ehMarco(x.key) && x.mes === null);
  return b ? { key: b.key, faltam: Math.max(1, b.meses - mesesBons) } : null;
}

export const ehMes = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v);
export const mesDaData = (d: string) => `${d.slice(0, 7)}-01`;
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 10);
}
export function nomeDoMes(mes: string): string {
  return new Date(`${mes}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Por que este mês não pode ser publicado, já com o que fazer; null = pode. */
export function impedimento({ ligado, inicio, mes, hoje, destaques }: {
  ligado: boolean; inicio: string; mes: string; hoje: string; destaques: number;
}): string | null {
  if (!ligado) return "O programa está desligado. Ligue para poder publicar.";
  if (mes < inicio) return `O programa começa em ${nomeDoMes(inicio)}. Para publicar este mês, mude o início nas configurações.`;
  if (mes >= mesDaData(hoje)) return `Prévia: ${nomeDoMes(mes)} ainda não terminou. Publique a partir de ${somarMeses(mes, 1).split("-").reverse().join("/")}.`;
  if (destaques === 0) return "Ninguém alcançou o mínimo neste mês, então não há destaque para publicar.";
  return null;
}

/** "▲ 12 pontos vs. mês anterior" em palavras; null quando falta uma das notas. */
export function variacao(atual: number | null, anterior: number | null): { sentido: "alta" | "queda" | "igual"; texto: string } | null {
  if (atual === null || anterior === null) return null;
  const d = uma(atual - anterior);
  if (d === 0) return { sentido: "igual", texto: "igual ao mês anterior" };
  const n = Math.abs(d).toLocaleString("pt-BR");
  return { sentido: d > 0 ? "alta" : "queda", texto: `${n} ${Math.abs(d) === 1 ? "ponto" : "pontos"} ${d > 0 ? "acima" : "abaixo"} do mês anterior` };
}

// ------------------------------------------------------------ formulário de configuração

export interface PessoaForm { profile_id: string; included: boolean; counts_as: string | null }
export interface ConfigForm {
  settings: { starts_on: string; min_tasks: number; min_score: number; notice_days: number };
  metrics: { metric_key: MetricaKey; enabled: boolean; weight: number; target_pct: number; limit_value: number | null }[];
  people: PessoaForm[];
  badges: { badge_key: BadgeKey; enabled: boolean; months: number }[];
}

const numero = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim().replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
};

export function lerConfiguracao(f: FormData, metricas: Pick<Metrica, "key" | "grupo">[], pessoaIds: string[]):
  { ok: true; config: ConfigForm } | { ok: false; erro: string } {
  const falha = (erro: string) => ({ ok: false as const, erro });
  const inteiro = (campo: string, min: number, max: number) => {
    const n = numero(f.get(campo));
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };

  const inicio = `${String(f.get("inicio") ?? "")}-01`;
  if (!ehMes(inicio)) return falha("Informe o primeiro mês do programa.");
  const minTarefas = inteiro("min_tarefas", 1, 1000);
  if (minTarefas === null) return falha("O mínimo de tarefas deve ser um número inteiro de 1 a 1000.");
  const minPontos = inteiro("min_pontos", 0, 100);
  if (minPontos === null) return falha("A pontuação mínima deve ser um número inteiro de 0 a 100.");
  const dias = inteiro("dias_aviso", 1, 31);
  if (dias === null) return falha("Os dias de aviso devem ficar entre 1 e 31.");

  const metrics: ConfigForm["metrics"] = [];
  for (const { key } of metricas) {
    const def = METRICAS[key];
    const peso = numero(f.get(`peso_${key}`));
    const meta = numero(f.get(`meta_${key}`));
    const prazo = def.prazo ? inteiro(`prazo_${key}`, 1, 365) : null;
    if (!(peso >= 0 && peso <= 100)) return falha(`"${def.label}": o peso deve ficar entre 0 e 100.`);
    if (!(meta > 0 && meta <= 100)) return falha(`"${def.label}": a meta deve ficar entre 1 e 100%.`);
    if (def.prazo && prazo === null) return falha(`"${def.label}": o prazo deve ser um número inteiro de 1 a 365.`);
    metrics.push({ metric_key: key, enabled: f.get(`ativa_${key}`) === "on", weight: peso, target_pct: meta, limit_value: prazo });
  }
  for (const g of GRUPOS) {
    const ativas = metrics.filter((m) => m.enabled && metricas.find((x) => x.key === m.metric_key)!.grupo === g.key);
    const soma = uma(ativas.reduce((s, m) => s + m.weight, 0));
    if (ativas.length > 0 && soma !== 100) return falha(`${g.label}: os pesos das métricas ligadas somam ${soma.toLocaleString("pt-BR")}. Ajuste para somar 100.`);
  }

  const badges: ConfigForm["badges"] = [];
  for (const key of BADGE_KEYS) {
    const meses = inteiro(`meses_${key}`, 1, 24);
    if (meses === null) return falha(`Badge "${BADGES[key].nome}": os meses devem ser um número inteiro de 1 a 24.`);
    badges.push({ badge_key: key, enabled: f.get(`badge_${key}`) === "on", months: meses });
  }

  const marcos = badges.filter((b) => b.enabled && ehMarco(b.badge_key));
  const fora = marcos.find((b, i) => i > 0 && b.months <= marcos[i - 1].months);
  if (fora) return falha(`Trilha: "${BADGES[fora.badge_key].nome}" precisa de mais meses que o marco anterior.`);

  const people: PessoaForm[] = pessoaIds.map((id) => {
    const outro = String(f.get(`soma_${id}`) ?? "");
    return { profile_id: id, included: f.get(`participa_${id}`) === "on", counts_as: pessoaIds.includes(outro) && outro !== id ? outro : null };
  });
  // Um login só se soma a um login principal: sem corrente nem volta.
  const somados = new Set(people.filter((p) => p.counts_as).map((p) => p.profile_id));
  if (people.some((p) => p.counts_as && somados.has(p.counts_as))) return falha("Um login somado a outro não pode receber a soma de um terceiro. Some todos ao login principal.");
  return { ok: true, config: { settings: { starts_on: inicio, min_tasks: minTarefas, min_score: minPontos, notice_days: dias }, metrics, people, badges } };
}
