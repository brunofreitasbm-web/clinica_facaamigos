"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getDisabledLocks } from "@/lib/locks-server";
import { isLockKey, nextDisabledLocks } from "@/lib/locks";
import type { ActionResult } from "@/lib/action-result";

export async function setLock(key: string, enabled: boolean): Promise<ActionResult> {
  const gate = await requireStaff(["gestor"]);
  if (!gate.ok) return { success: false, error: gate.error };
  if (!isLockKey(key)) return { success: false, error: "Trava desconhecida." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clinics")
    .update({ disabled_locks: nextDisabledLocks(await getDisabledLocks(supabase), key, enabled) })
    .eq("id", DEV_CLINIC_ID)
    .select("id");

  if (error || !data?.length) return { success: false, error: "Não foi possível salvar. Tente de novo." };

  revalidatePath("/gestor/cadastros/trava");
  return { success: true };
}
