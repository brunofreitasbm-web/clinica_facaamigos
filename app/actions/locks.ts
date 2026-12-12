"use server";

import { createClient } from "@/lib/supabase/server";
import { getDisabledLocks } from "@/lib/locks-server";

export async function fetchDisabledLocks(): Promise<string[]> {
  return getDisabledLocks(await createClient());
}
