import type { Supa } from "@/lib/supa";
import { getDraftConversationMessages, getDraftDocumentRequests } from "./draft-conversation";
import { getDraftPendencySources } from "./draft-pendency-sources";
import type { DraftConversationContext } from "./draft-mapper";
import type { DraftRow } from "./draft-select";

export async function loadDraftContext(supabase: Supa, rows: DraftRow[]): Promise<DraftConversationContext> {
  const phones = [...new Set(rows.map((d) => d.source_phone).filter((p): p is string => Boolean(p)))];
  const patientIds = [...new Set(rows.map((d) => d.patient_id).filter((p): p is string => Boolean(p)))];
  const [messagesByPhone, requestsByPhone, sources] = await Promise.all([
    getDraftConversationMessages(supabase, phones),
    getDraftDocumentRequests(supabase, phones),
    getDraftPendencySources(
      supabase,
      rows.map((d) => d.id),
      patientIds,
      phones,
    ),
  ]);
  return { sources, messagesByPhone, requestsByPhone };
}
