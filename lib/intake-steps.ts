/**
 * Checklist operacional de entrada (Módulo 3 MAAIS, slide 20 "checklist
 * operacional de entrada de clientes"). Uma linha por (paciente, etapa) em
 * `intake_steps` — ver supabase/migrations/20260906000001_intake_journey.sql.
 * A maioria das etapas é concluída automaticamente por triggers de banco
 * quando o evento correspondente acontece (ex.: aprovar o plano conclui
 * `pts_validado`); esta lista só documenta a etapa e serve pra render.
 */
export type IntakeStepKey =
  | "primeiro_contato"
  | "agendamento_anamnese"
  | "contrato_enviado"
  | "contrato_assinado"
  | "pagamento_confirmado"
  | "grupo_whatsapp"
  | "anamnese_realizada"
  | "equipe_definida"
  | "planejamento_avaliacao"
  | "avaliacoes_realizadas"
  | "reuniao_interdisciplinar"
  | "pts_construido"
  | "pts_validado"
  | "devolutiva_familia";

type IntakeStepStatus = "pendente" | "concluida" | "nao_aplicavel";

type IntakeStepDef = { key: IntakeStepKey; label: string; responsavel: string };

export const INTAKE_STEP_CATALOG: IntakeStepDef[] = [
  { key: "primeiro_contato", label: "Primeiro contato", responsavel: "Recepção" },
  { key: "agendamento_anamnese", label: "Agendamento da 1ª avaliação (anamnese)", responsavel: "Recepção" },
  { key: "contrato_enviado", label: "Contrato enviado", responsavel: "Recepção" },
  { key: "contrato_assinado", label: "Contrato assinado", responsavel: "Recepção" },
  { key: "pagamento_confirmado", label: "Pagamento confirmado (particular)", responsavel: "Recepção" },
  { key: "grupo_whatsapp", label: "Inclusão no grupo de WhatsApp", responsavel: "Recepção" },
  { key: "anamnese_realizada", label: "1ª avaliação (anamnese) realizada", responsavel: "RT / Supervisor de área" },
  { key: "equipe_definida", label: "Definição da equipe de avaliação", responsavel: "Supervisor geral / RT" },
  { key: "planejamento_avaliacao", label: "Planejamento da avaliação", responsavel: "Supervisor geral / RT" },
  { key: "avaliacoes_realizadas", label: "Avaliações por área realizadas", responsavel: "Terapeutas" },
  { key: "reuniao_interdisciplinar", label: "Reunião técnica multidisciplinar", responsavel: "Equipe" },
  { key: "pts_construido", label: "Construção do PTS", responsavel: "Terapeutas e supervisores" },
  { key: "pts_validado", label: "Revisão e validação do PTS", responsavel: "Supervisor geral / RT" },
  { key: "devolutiva_familia", label: "Devolutiva à família", responsavel: "RT / Supervisor de área" },
];

export type IntakeStepRow = {
  id: string;
  step_key: IntakeStepKey;
  status: IntakeStepStatus;
  due_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  completedByName: string | null;
  notes: string | null;
};
