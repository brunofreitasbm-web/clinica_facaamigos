"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireGuardian } from "@/lib/require-guardian";

/** O responsável abriu o link de avaliação do Google: o convite fixo deixa de aparecer para ele. */
export async function recordGoogleReviewClick(): Promise<void> {
  const gate = await requireGuardian();
  if (!gate.ok) return;
  const supabase = await createClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("google_review_clicks")
    .upsert({ profile_id: gate.userId }, { onConflict: "profile_id", ignoreDuplicates: true });
  if (error) {
    // O link já abriu; o convite só continua na tela até o próximo clique.
    console.error("google_review_clicks:", error.message);
    return;
  }
  revalidatePath("/familia");
}
