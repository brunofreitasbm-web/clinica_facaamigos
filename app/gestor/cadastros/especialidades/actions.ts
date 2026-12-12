"use server";

import type { ActionResult } from "@/lib/action-result";
import { makeSlugCatalogActions, makeToggleActive } from "../catalog-actions";

const TARGET = { table: "specialties", path: "/gestor/cadastros/especialidades" };

const catalog = makeSlugCatalogActions({
  ...TARGET,
  withDiscipline: false,
  messages: {
    noName: "Dê um nome à especialidade.",
    duplicate: "Já existe uma especialidade com um nome muito parecido.",
    denied: "Você não tem permissão para cadastrar especialidades.",
    renameFailed: "Não foi possível renomear esta especialidade.",
  },
});
const toggle = makeToggleActive(TARGET, "Não foi possível atualizar esta especialidade.");

/**
 * Catálogo de especialidades profissionais (musicoterapia, fisioterapia,
 * psicologia ABA, fonoaudiologia, etc.) — specialties, RLS restrita a
 * supervisor/gestor (specialties_manage_ins/upd). `value` é uma chave
 * estável que pode vir a ser referenciada por outras tabelas (ex.: perfil
 * do terapeuta); por isso não existe deleteSpecialty aqui, só
 * toggleSpecialtyActive.
 */
export async function createSpecialty(formData: FormData): Promise<ActionResult> {
  return catalog.create(formData);
}

export async function renameSpecialtyLabel(specialtyId: string, formData: FormData): Promise<ActionResult> {
  return catalog.renameLabel(specialtyId, formData);
}

export async function toggleSpecialtyActive(specialtyId: string, active: boolean): Promise<ActionResult> {
  return toggle(specialtyId, active);
}
