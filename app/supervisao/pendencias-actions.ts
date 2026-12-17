"use server";

import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { listJourneyPending } from "@/lib/journey-pending";
import { carregarFilaCobranca, type ItemCobranca } from "@/lib/asaas/fila-cobranca";
import type { PendingItem } from "@/lib/journey-pending-pure";

export type PendenciasData = { items: PendingItem[]; cobranca: ItemCobranca[] };
export type PendenciasResult = ({ success: true } & PendenciasData) | { success: false; error: string };

/** Carrega a aba Pendências só quando ela é aberta (fora do carregamento inicial da Supervisão). */
export async function carregarPendenciasAction(): Promise<PendenciasResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  try {
    const supabase = await createClient();
    const [items, cobranca] = await Promise.all([
      listJourneyPending(supabase),
      // Falha na fila de cobrança nunca derruba a aba.
      carregarFilaCobranca(supabase, todayInTimeZone(CLINIC_TIMEZONE)).catch(() => [] as ItemCobranca[]),
    ]);
    return { success: true, items, cobranca };
  } catch {
    return { success: false, error: "Não foi possível carregar as pendências." };
  }
}
