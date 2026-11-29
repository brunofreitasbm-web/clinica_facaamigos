"use server";

import type { ActionResult } from "@/lib/action-result";
import { insertCatalogRow, makeToggleActive } from "../catalog-actions";

const TARGET = { table: "at_modalities", path: "/gestor/cadastros/modalidades-at" };

const toggle = makeToggleActive(TARGET, "Não foi possível atualizar esta modalidade.");

/**
 * Catálogo de modalidade de Acompanhamento Terapêutico (escolar, domiciliar,
 * comunitária, clínica…) — at_modalities, RLS restrita a supervisor/gestor
 * (at_modalities_manage_*, 20260913040000_at_therapeutic_followup.sql).
 * Referenciada por at_sessions.modality_id, por isso não existe delete aqui,
 * só toggleAtModalityActive (mesmo racional de especialidades-manager.tsx).
 */
export async function createAtModality(formData: FormData): Promise<ActionResult> {
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;

  if (!name) return { success: false, error: "Dê um nome à modalidade." };

  return insertCatalogRow(TARGET, { name, description }, {
    duplicate: "Já existe uma modalidade com esse nome.",
    denied: "Você não tem permissão para cadastrar modalidades.",
  });
}

export async function toggleAtModalityActive(modalityId: string, active: boolean): Promise<ActionResult> {
  return toggle(modalityId, active);
}
