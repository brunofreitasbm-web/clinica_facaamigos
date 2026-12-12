"use server";

import type { ActionResult } from "@/lib/action-result";
import { makeSlugCatalogActions, makeToggleActive } from "../catalog-actions";

const TARGET = { table: "intervention_catalog", path: "/gestor/cadastros/intervencoes" };

const catalog = makeSlugCatalogActions({
  ...TARGET,
  withDiscipline: true,
  messages: {
    noName: "Dê um nome à intervenção.",
    duplicate: "Já existe uma intervenção com um nome muito parecido.",
    denied: "Você não tem permissão para cadastrar intervenções.",
    renameFailed: "Não foi possível renomear esta intervenção.",
  },
});
const toggle = makeToggleActive(TARGET, "Não foi possível atualizar esta intervenção.");

/**
 * Catálogo de intervenções do terapeuta — intervention_catalog, RLS
 * restrita a supervisor/gestor (intervention_catalog_manage_ins/upd). Mesmo
 * desenho de app/gestor/cadastros/comportamentos/actions.ts:
 * `value` vira a chave gravada em session_intervention_logs.intervention_value
 * (append-only), então não existe delete aqui, só toggleInterventionActive, e
 * renomear muda só o rótulo.
 */
export async function createIntervention(formData: FormData): Promise<ActionResult> {
  return catalog.create(formData);
}

export async function renameInterventionLabel(interventionId: string, formData: FormData): Promise<ActionResult> {
  return catalog.renameLabel(interventionId, formData);
}

export async function toggleInterventionActive(interventionId: string, active: boolean): Promise<ActionResult> {
  return toggle(interventionId, active);
}
