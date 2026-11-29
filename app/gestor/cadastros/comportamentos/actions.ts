"use server";

import type { ActionResult } from "@/lib/action-result";
import { makeSlugCatalogActions, makeToggleActive } from "../catalog-actions";

const TARGET = { table: "behavior_catalog", path: "/gestor/cadastros/comportamentos" };

const catalog = makeSlugCatalogActions({
  ...TARGET,
  withDiscipline: true,
  messages: {
    noName: "Dê um nome ao comportamento.",
    duplicate: "Já existe um comportamento com um nome muito parecido.",
    denied: "Você não tem permissão para cadastrar comportamentos.",
    renameFailed: "Não foi possível renomear este comportamento.",
  },
});
const toggle = makeToggleActive(TARGET, "Não foi possível atualizar este comportamento.");

/**
 * Catálogo de comportamentos-alvo (PRD §9.4 "lista configurável pelo
 * supervisor") — behavior_catalog, RLS restrita a supervisor/gestor
 * (behavior_catalog_manage_ins/upd). `value` vira a chave gravada dentro de
 * session_notes.structured (append-only): por isso não existe deleteBehavior
 * aqui, só toggleBehaviorActive. Renomear muda só o rótulo, nunca o `value`.
 */
export async function createBehavior(formData: FormData): Promise<ActionResult> {
  return catalog.create(formData);
}

export async function renameBehaviorLabel(behaviorId: string, formData: FormData): Promise<ActionResult> {
  return catalog.renameLabel(behaviorId, formData);
}

export async function toggleBehaviorActive(behaviorId: string, active: boolean): Promise<ActionResult> {
  return toggle(behaviorId, active);
}
