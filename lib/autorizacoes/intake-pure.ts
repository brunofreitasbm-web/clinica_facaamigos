// "Cadastros novos" em Autorizações: contatos do WhatsApp do plano do robô (Fila de entrada) que já
// estão na etapa da guia. A Fila continua com eles (documentos, resposta do plano, agendamento); aqui
// é só o envio da primeira guia pelo robô. PURO (testado em tests/autorizacoes-intake-pure.test.ts).

import type { FilaItem } from "../fila/fila-model-pure.ts";
import { robotPortalForInsurer } from "../portal-robot-pure.ts";

export type IntakeRow = {
  /** Id do item na Fila de entrada (link ?item=). */
  id: string;
  draftId: string;
  name: string;
  guardian: string | null;
  phone: string | null;
  plan: string | null;
  stepKind: "send_guide" | "plan_more_docs" | "wait_plan";
  stepText: string;
  createdAt: string;
};

const GUIDE_STEPS = new Set(["send_guide", "plan_more_docs", "wait_plan"]);

/** Contatos (não pacientes de cadastro direto, que já aparecem na lista de Pacientes) na etapa da guia. */
export function intakeRows(items: readonly FilaItem[]): IntakeRow[] {
  return items
    .filter((i) => i.kind === "draft" && GUIDE_STEPS.has(i.step.kind) && robotPortalForInsurer(i.plan))
    .map((i) => ({
      id: i.id,
      draftId: i.draftId,
      name: i.child,
      guardian: i.guardian,
      phone: i.phone,
      plan: i.plan,
      stepKind: i.step.kind as IntakeRow["stepKind"],
      stepText: i.step.listText,
      createdAt: i.createdAt,
    }))
    .sort((a, b) => Number(b.stepKind === "send_guide") - Number(a.stepKind === "send_guide") || a.createdAt.localeCompare(b.createdAt));
}
