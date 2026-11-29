import type { SupabaseClient } from "@supabase/supabase-js";
import type { Supa } from "@/lib/supa";

export type DraftPendencySources = {
  botByDraft: Map<string, unknown>;
  docCategoriesByPatient: Map<string, string[]>;
  insuredPatients: Set<string>;
  insuredPhones: Set<string>;
};

/**
 * Insumos do cálculo de pendências (lib/lead-pendencies.ts) que não vêm na
 * consulta principal: o que o responsável digitou no bot (`bot_collected`,
 * migration 20260921060000 — fora de database.types.ts, daí a leitura solta),
 * as categorias dos documentos do paciente-lead (a mídia mandada depois de uma
 * cobrança entra em `documents`, não no rascunho) e se já há convênio
 * identificado (vínculo do paciente ou plano detectado na conversa). Uma
 * consulta por tabela para todos os rascunhos — nunca uma por rascunho.
 */
export async function getDraftPendencySources(
  supabase: Supa,
  draftIds: string[],
  patientIds: string[],
  phones: string[],
): Promise<DraftPendencySources> {
  const sources: DraftPendencySources = {
    botByDraft: new Map(),
    docCategoriesByPatient: new Map(),
    insuredPatients: new Set(),
    insuredPhones: new Set(),
  };

  const [bot, docs, insurance, conversations] = await Promise.all([
    draftIds.length > 0
      ? (supabase as unknown as SupabaseClient).from("registration_drafts").select("id, bot_collected").in("id", draftIds)
      : null,
    patientIds.length > 0 ? supabase.from("documents").select("patient_id, category").in("patient_id", patientIds) : null,
    patientIds.length > 0
      ? supabase.from("patient_insurance").select("patient_id, insurer_id, is_private").in("patient_id", patientIds)
      : null,
    phones.length > 0
      ? supabase.from("twilio_conversations").select("phone_number, insurer_id").in("phone_number", phones).not("insurer_id", "is", null)
      : null,
  ]);

  for (const row of (bot?.data ?? []) as { id: string; bot_collected: unknown }[]) {
    sources.botByDraft.set(row.id, row.bot_collected);
  }
  for (const row of docs?.data ?? []) {
    if (!row.patient_id || !row.category) continue;
    const list = sources.docCategoriesByPatient.get(row.patient_id) ?? [];
    list.push(row.category);
    sources.docCategoriesByPatient.set(row.patient_id, list);
  }
  for (const row of insurance?.data ?? []) {
    if (row.insurer_id && !row.is_private) sources.insuredPatients.add(row.patient_id);
  }
  for (const row of conversations?.data ?? []) {
    if (row.phone_number) sources.insuredPhones.add(row.phone_number);
  }
  return sources;
}
