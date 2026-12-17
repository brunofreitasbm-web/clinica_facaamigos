// Pendências da jornada do paciente (aba "Pendências" da Supervisão): lógica pura
// (sem imports "@/") para ser testável com node:test (tests/journey-pending.test.ts).

export type PendingStageKey =
  | "autorizacao"
  | "agendar_avaliacao"
  | "avaliacao_pendente"
  | "registrar_guia"
  | "relatorio_anamnese"
  | "ambiente_naturalistico"
  | "criar_pts"
  | "revisar_pts"
  | "reuniao_devolutiva"
  | "marcar_sessao"
  | "evolucao";

export type PendingOwner = "Recepção" | "Terapeuta avaliador" | "Terapeuta" | "Supervisão";

/** Ordem = ordem da jornada. `minDays`: a partir de quantos dias parado vira pendência (ajustável aqui). */
export const PENDING_STAGES: readonly { key: PendingStageKey; label: string; action: string; owner: PendingOwner; minDays: number }[] = [
  { key: "autorizacao", label: "Autorização do plano", action: "Enviar guia ao plano", owner: "Recepção", minDays: 3 },
  { key: "agendar_avaliacao", label: "Agendar 1ª avaliação", action: "Agendar avaliação", owner: "Recepção", minDays: 3 },
  { key: "avaliacao_pendente", label: "Avaliação sem conclusão", action: "Concluir avaliação", owner: "Terapeuta avaliador", minDays: 1 },
  { key: "registrar_guia", label: "Guia a registrar", action: "Registrar autorização", owner: "Recepção", minDays: 3 },
  { key: "relatorio_anamnese", label: "Relatório de anamnese", action: "Registrar relatório", owner: "Terapeuta avaliador", minDays: 3 },
  { key: "ambiente_naturalistico", label: "Avaliação em ambiente naturalístico", action: "Abrir avaliação", owner: "Supervisão", minDays: 7 },
  { key: "criar_pts", label: "PTS a criar", action: "Criar PTS", owner: "Terapeuta avaliador", minDays: 50 },
  { key: "revisar_pts", label: "PTS a aprovar", action: "Aprovar PTS", owner: "Supervisão", minDays: 3 },
  { key: "reuniao_devolutiva", label: "Reunião de devolutiva", action: "Agendar devolutiva", owner: "Supervisão", minDays: 45 },
  { key: "marcar_sessao", label: "Marcar sessões", action: "Marcar sessão", owner: "Recepção", minDays: 3 },
  { key: "evolucao", label: "Evolução atrasada", action: "Cobrar evolução", owner: "Terapeuta", minDays: 1 },
];

/** Prazo da devolutiva à família: 60 dias da anamnese (intake_journey.sql). */
export const DEVOLUTIVA_DEADLINE_DAYS = 60;

/** Etapa do quadro "Próximo passo" → etapa do painel; null = nada a cobrar. */
export function stageOfJourney(key: string): PendingStageKey | null {
  switch (key) {
    case "aguardando_envio_guia":
    case "aguardando_autorizacao":
      return "autorizacao";
    case "agendar_avaliacao":
      return "agendar_avaliacao";
    case "avaliacao_agendada":
      return "avaliacao_pendente";
    case "registrar_guia":
    case "criar_pts":
    case "revisar_pts":
    case "marcar_sessao":
      return key;
    default:
      return null;
  }
}

export type PendingCandidate = {
  id: string;
  /** null na evolução atrasada (a consulta só traz o nome do paciente). */
  patientId: string | null;
  patientName: string;
  stage: PendingStageKey;
  /** Desde quando está parado (ISO). */
  since: string;
  /** Pessoa responsável, quando se sabe (avaliador, terapeuta da evolução). */
  ownerName?: string | null;
  detail?: string | null;
};

export type PendingItem = PendingCandidate & {
  stageLabel: string;
  action: string;
  owner: PendingOwner;
  daysStuck: number;
  /** Devolutiva além dos 60 dias; nas demais, vale sempre (já passou do mínimo). */
  late: boolean;
};

const DAY_MS = 86_400_000;

/** Filtra o que já passou do mínimo da etapa e ordena: etapa da jornada, depois mais parado primeiro. */
export function buildJourneyPending(candidates: PendingCandidate[], now: number): PendingItem[] {
  const order = new Map(PENDING_STAGES.map((s, i) => [s.key, i]));
  const items: PendingItem[] = [];
  for (const c of candidates) {
    const stage = PENDING_STAGES[order.get(c.stage)!];
    const daysStuck = Math.floor((now - new Date(c.since).getTime()) / DAY_MS);
    if (daysStuck < stage.minDays) continue;
    items.push({
      ...c,
      stageLabel: stage.label,
      action: stage.action,
      owner: stage.owner,
      daysStuck,
      late: c.stage === "reuniao_devolutiva" ? daysStuck > DEVOLUTIVA_DEADLINE_DAYS : true,
    });
  }
  return items.sort((a, b) => order.get(a.stage)! - order.get(b.stage)! || b.daysStuck - a.daysStuck);
}

const fmtDay = (iso: string) => {
  const [, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}`;
};

export type DescribeContext = {
  /** Desde quando está parado (ISO). */
  since: string;
  now: number;
  insurer?: string | null;
  /** Avaliador ou terapeuta da sessão. */
  person?: string | null;
  /** Guia já enviada ao plano (ISO), quando se sabe. */
  guideSentAt?: string | null;
  /** Complemento já pronto (ex.: avaliação anterior cancelada). */
  extra?: string | null;
};

/** Frase curta e concreta do que falta em cada etapa (vocabulário do operador). */
export function describePending(stage: PendingStageKey, c: DescribeContext): string {
  const plano = c.insurer ? `ao plano ${c.insurer}` : "ao plano";
  const since = fmtDay(c.since);
  const por = c.person ? ` por ${c.person}` : "";
  switch (stage) {
    case "autorizacao":
      return c.guideSentAt ? `Guia enviada ${plano} em ${fmtDay(c.guideSentAt)}, sem resposta` : `Guia ainda não enviada ${plano}`;
    case "agendar_avaliacao":
      return `Plano autorizou em ${since}, falta marcar a 1ª avaliação${c.extra ? `. ${c.extra}` : ""}`;
    case "avaliacao_pendente":
      return `Avaliação de ${since}${c.person ? ` com ${c.person}` : ""} não foi concluída`;
    case "registrar_guia":
      return `Avaliada em ${since}, falta registrar a guia${c.insurer ? ` do plano ${c.insurer}` : ""}`;
    case "relatorio_anamnese":
      return `Avaliada em ${since}${por}, relatório não registrado`;
    case "ambiente_naturalistico":
      return c.extra ?? "Avaliação em ambiente naturalístico não concluída";
    case "criar_pts":
      return `PTS não criado desde ${since}${por}`;
    case "revisar_pts":
      return `Avaliada em ${since}, PTS aguardando sua aprovação`;
    case "marcar_sessao":
      return `PTS aprovado em ${since}, nenhuma sessão marcada`;
    case "reuniao_devolutiva": {
      const days = Math.floor((c.now - new Date(c.since).getTime()) / DAY_MS);
      const left = DEVOLUTIVA_DEADLINE_DAYS - days;
      return left >= 0
        ? `Anamnese em ${since}, devolutiva à família: faltam ${left} ${left === 1 ? "dia" : "dias"} do prazo`
        : `Anamnese em ${since}, devolutiva atrasada há ${-left} ${left === -1 ? "dia" : "dias"}`;
    }
    case "evolucao":
      return `Sessão de ${since}${c.person ? ` com ${c.person}` : ""} sem evolução`;
  }
}
