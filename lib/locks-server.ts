import type { SupabaseClient } from "@supabase/supabase-js";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { isLockOn, type LockKey } from "@/lib/locks";

/** Falha de leitura devolve lista vazia, ou seja, tudo travado. */
export async function getDisabledLocks(supabase: SupabaseClient<any>): Promise<string[]> {
  const { data } = await supabase.from("clinics").select("disabled_locks").eq("id", DEV_CLINIC_ID).maybeSingle();
  return (data as { disabled_locks?: string[] } | null)?.disabled_locks ?? [];
}

export async function lockOn(supabase: SupabaseClient<any>, key: LockKey): Promise<boolean> {
  return isLockOn(await getDisabledLocks(supabase), key);
}
