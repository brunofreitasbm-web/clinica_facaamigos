import type { Supa } from "@/lib/supa";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { pickConsolidatedDraft } from "@/lib/intake-detail-pick-pure";
import type { PendingRegistrationDraft } from "./draft-types";
import { getPendingRegistrationDrafts } from "./pending-drafts";
import { getSingleRegistrationDraft } from "./single-draft";

/**
 * O MESMO rascunho consolidado que a Fila de entrada mostra na lista: passa pela mesma consolidação de
 * getPendingRegistrationDrafts (arquivos, dados, pipeline, pendências e etapa mesclados entre conversas do
 * mesmo caso) e escolhe o item pelo id. Lista e detalhe não podem divergir, porque os botões do detalhe
 * saem do mesmo modelo de etapas. Se o caso já saiu da fila, cai no rascunho avulso.
 *
 * `memberIds` são os rascunhos que a lista mesclou neste caso (FilaItem.memberDraftIds): consolida só eles,
 * o que dá o mesmo grupo da lista sem reler a fila inteira. Leitura pura: nunca grava a mesclagem.
 */
export async function getConsolidatedRegistrationDraft(
  supabase: Supa,
  draftId: string,
  memberIds: string[],
  clinicId: string = DEV_CLINIC_ID,
): Promise<PendingRegistrationDraft | null> {
  const consolidated = await getPendingRegistrationDrafts(supabase, clinicId, { onlyIds: memberIds, persistMerge: false });
  return pickConsolidatedDraft(consolidated, draftId) ?? (await getSingleRegistrationDraft(supabase, draftId, clinicId));
}
