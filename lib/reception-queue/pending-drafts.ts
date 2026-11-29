import type { Supa } from "@/lib/supa";
import { isMissingIntakeColumnError } from "@/lib/intake-columns-pure";
import { isBotDatumPresent } from "@/lib/lead-pendencies";
import { isJobInquiryLead } from "@/lib/job-inquiry-pure";
import { consolidateRegistrationDrafts } from "@/lib/draft-merge";
import type { PendingRegistrationDraft } from "./draft-types";
import { DRAFT_COLUMNS, LEGACY_DRAFT_COLUMNS, applyDraftReadFilters, type DraftRow } from "./draft-select";
import { loadDraftContext } from "./draft-context";
import { toPendingDraft, type DraftConversationContext } from "./draft-mapper";

/** Candidatura a emprego (currículo/vaga) não é lead de paciente: não entra na fila. */
function isJobInquiryDraft(d: DraftRow, ctx: DraftConversationContext): boolean {
  const ext = d.extracted && typeof d.extracted === "object" ? (d.extracted as Record<string, unknown>) : null;
  const pat = ext?.patient && typeof ext.patient === "object" ? (ext.patient as Record<string, unknown>) : null;
  const inbound = (d.source_phone ? ctx.messagesByPhone.get(d.source_phone) : undefined)?.filter((m) => m.direction === "inbound") ?? [];
  return isJobInquiryLead({
    texts: [typeof pat?.complaint_hint === "string" ? pat.complaint_hint : null, d.guardian_message, ...inbound.map((m) => m.body)],
    fileTypes: (d.registration_draft_files ?? []).map((f) => f.detected_type),
    hasBotData: isBotDatumPresent(ctx.sources.botByDraft.get(d.id)),
  });
}

/** Partição estável: quem não tem mais nada faltando (pronto para conferir e avançar na linha do tempo) sobe; dentro de cada grupo segue o mais antigo primeiro. */
function readyFirst(drafts: PendingRegistrationDraft[]): PendingRegistrationDraft[] {
  return [
    ...drafts.filter((d) => d.pendencies.missingCount === 0),
    ...drafts.filter((d) => d.pendencies.missingCount > 0),
  ];
}

/**
 * Rascunhos do "cadastro assistido por IA" (registration_drafts,
 * 20260907000001) que ainda têm trabalho da recepção: os não validados nem
 * rejeitados — inclusive os que a IA ainda não leu (pending/processing) e os
 * que ela não conseguiu ler (failed) — e os já validados que ainda não foram
 * habilitados para agendamento (etapa 3 da linha do tempo, 20260921050000).
 * O contato só sai da fila quando o cadastro está conferido E a Supervisão
 * já pode agendar.
 * A extração automática é só um acelerador: o que a família mandou (arquivos,
 * legenda e a conversa do WhatsApp) já basta pra recepção trabalhar o
 * contato, então o item entra na fila desde o primeiro arquivo, sem esperar
 * a IA.
 *
 * Já consolidados entre conversas do mesmo caso.
 * - `onlyIds`: lê só esses rascunhos, inclusive os já rejeitados por mescla (o detalhe da Fila passa os
 *   mesclados no caso; não relê a fila inteira).
 * - `persistMerge: false`: consolida só em memória, sem gravar a mesclagem (leituras como o GET do detalhe).
 */
export async function getPendingRegistrationDrafts(
  supabase: Supa,
  clinicId: string,
  opts: { onlyIds?: string[]; persistMerge?: boolean } = {},
): Promise<PendingRegistrationDraft[]> {
  const onlyIds = opts.onlyIds;
  if (onlyIds && onlyIds.length === 0) return [];
  const fullQuery = supabase.from("registration_drafts").select(DRAFT_COLUMNS).eq("clinic_id", clinicId);
  const full = await applyDraftReadFilters(fullQuery, onlyIds).order("created_at", { ascending: true });
  let data: DraftRow[] | null = full.data as DraftRow[] | null;
  if (full.error) {
    if (isMissingIntakeColumnError(full.error)) {
      // Migration das colunas plan_denied/plan_more_docs ainda não aplicada: lê sem elas.
      const legacyQuery = supabase.from("registration_drafts").select(LEGACY_DRAFT_COLUMNS).eq("clinic_id", clinicId);
      const legacy = await applyDraftReadFilters(legacyQuery, onlyIds).order("created_at", { ascending: true });
      if (legacy.error) {
        console.error("getPendingRegistrationDrafts: erro ao ler registration_drafts", legacy.error.code, legacy.error.message);
      }
      data = ((legacy.data ?? []) as unknown as DraftRow[]).map((r) => ({ ...r, plan_denied_at: null, plan_more_docs_at: null }));
    } else {
      console.error("getPendingRegistrationDrafts: erro ao ler registration_drafts", full.error.code, full.error.message);
    }
  }

  const allRows = data ?? [];
  const ctx = await loadDraftContext(supabase, allRows);
  const rows = allRows.filter((d) => !isJobInquiryDraft(d, ctx));
  const drafts = rows.map((d) => toPendingDraft(d, ctx));
  const rawExtractedByDraft = new Map<string, unknown>(rows.map((d) => [d.id, d.extracted]));
  const consolidated = consolidateRegistrationDrafts(drafts, ctx.sources, rawExtractedByDraft, {
    persist: opts.persistMerge !== false,
  });
  return readyFirst(consolidated);
}
