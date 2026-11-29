import type { Supa } from "@/lib/supa";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { isMissingIntakeColumnError } from "@/lib/intake-columns-pure";
import type { PendingRegistrationDraft } from "./draft-types";
import { DRAFT_COLUMNS, LEGACY_DRAFT_COLUMNS, type DraftRow } from "./draft-select";
import { loadDraftContext } from "./draft-context";
import { toPendingDraft } from "./draft-mapper";

async function readDraftRow(supabase: Supa, draftId: string): Promise<DraftRow | null> {
  const fullRes = await supabase.from("registration_drafts").select(DRAFT_COLUMNS).eq("id", draftId).maybeSingle();
  if (!fullRes.error) return fullRes.data as DraftRow | null;
  if (!isMissingIntakeColumnError(fullRes.error)) {
    console.error("getSingleRegistrationDraft: erro ao ler registration_drafts", fullRes.error.code, fullRes.error.message);
    return fullRes.data as DraftRow | null;
  }
  // Migration das colunas plan_denied/plan_more_docs ainda não aplicada: lê sem elas.
  const legacy = await supabase.from("registration_drafts").select(LEGACY_DRAFT_COLUMNS).eq("id", draftId).maybeSingle();
  if (legacy.error) {
    console.error("getSingleRegistrationDraft: erro ao ler registration_drafts", legacy.error.code, legacy.error.message);
  }
  return legacy.data ? { ...(legacy.data as unknown as DraftRow), plan_denied_at: null, plan_more_docs_at: null } : null;
}

/**
 * Busca e mapeia um ÚNICO rascunho de cadastramento por ID para carregamento instantâneo.
 */
export async function getSingleRegistrationDraft(
  supabase: Supa,
  draftId: string,
  clinicId: string = DEV_CLINIC_ID,
): Promise<PendingRegistrationDraft | null> {
  const d = await readDraftRow(supabase, draftId);
  if (!d) return null;
  return toPendingDraft(d, await loadDraftContext(supabase, [d]));
}
