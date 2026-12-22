"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import type { ActionResult } from "@/lib/action-result";
import type { AnySupabase } from "@/lib/finance-hub/repo";
import { SERIES_START } from "@/lib/plan-indicators/period";
import { ENTRY_KEYS, parseEntry, type EntryKey } from "@/lib/plan-indicators/rules";

/** Grava (ou apaga, se vazio) um dos números digitados do mês. A RLS também só aceita gestor. */
export async function savePlanEntry(key: string, month: string, raw: string): Promise<ActionResult> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  if (
    !(ENTRY_KEYS as readonly string[]).includes(key) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    month < SERIES_START ||
    month > today.slice(0, 7)
  ) {
    return { success: false, error: "Mês ou indicador inválido. Recarregue a página." };
  }
  const value = parseEntry(String(raw), key === "folha_variavel" ? "%" : "R$");
  if (value === undefined) return { success: false, error: "Digite só o número, como 80.000 ou 2,5." };

  const supabase = (await createClient()) as AnySupabase;
  const table = supabase.from("plan_indicator_entries");
  const id = { key: key as EntryKey, competence_month: `${month}-01` };
  const { error } =
    value === null
      ? await table.delete().match(id)
      : await table.upsert(
          { ...id, value, updated_by: staff.userId, updated_at: new Date().toISOString() },
          { onConflict: "key,competence_month" },
        );
  if (error) {
    console.error("[gestor/plano] gravação:", error.message);
    return { success: false, error: "Não foi possível salvar. Tente de novo." };
  }
  revalidatePath("/gestor/plano");
  return { success: true };
}
