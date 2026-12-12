import type { Supa } from "@/lib/supa";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { PendingRegistrationDraft } from "./draft-types";
import { DRAFT_COLUMNS, type DraftRow } from "./draft-select";
import { loadDraftContext } from "./draft-context";
import { toPendingDraft } from "./draft-mapper";

async function readDraftRow(supabase: Supa, draftId: string): Promise<DraftRow | null> {
  const res = await supabase.from("registration_drafts").select(DRAFT_COLUMNS).eq("id", draftId).maybeSingle();
  if (res.error) {
    console.error("getSingleRegistrationDraft: erro ao ler registration_drafts", res.error.code, res.error.message);
  }
  return res.data as DraftRow | null;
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
