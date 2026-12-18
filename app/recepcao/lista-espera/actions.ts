"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/action-result";

const FINAL_STATUSES = ["chamado", "desistiu"] as const;
type FinalStatus = (typeof FINAL_STATUSES)[number];

/** Tira a família da espera: "chamado" (a recepção já falou com ela) ou "desistiu". */
export async function resolveWaitlistEntry(entryId: string, status: FinalStatus): Promise<ActionResult> {
  if (!entryId || !FINAL_STATUSES.includes(status)) return { success: false, error: "Família não encontrada. Atualize a página." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sua sessão expirou. Entre de novo." };

  const now = new Date().toISOString();
  // whatsapp_waitlist ainda não está em database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("whatsapp_waitlist")
    .update({ status, resolved_at: now, resolved_by: user.id, updated_at: now })
    .eq("id", entryId)
    .eq("status", "aguardando");
  if (error) return { success: false, error: "Não deu para salvar. Tente de novo." };

  revalidatePath("/recepcao/lista-espera");
  return { success: true };
}
