"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { APP_ORIGIN } from "@/lib/clinic-identity";
import { sendEmail } from "@/lib/email";
import { canInvite } from "@/lib/family-registration-pure";
import { buildInviteEmail } from "@/lib/family-invite-pure";
import { getFamilyRows } from "./data";

export type InviteResult = { success: true; sent: number; failed: number } | { success: false; error: string };

const BATCH = 5;

/** Convida uma família (`key`) ou todas as que podem receber. Quem pode é recalculado aqui, nunca vem da tela. */
export async function inviteFamilies(key: string | null): Promise<InviteResult> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const supabase = await createClient();
  const now = new Date();
  const targets = (await getFamilyRows(supabase, DEV_CLINIC_ID)).filter(
    (f) => (key === null || f.key === key) && canInvite(f, now),
  );
  if (targets.length === 0) return { success: false, error: "Nenhuma família para convidar agora." };

  // registration_invited_at ainda não está em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  let sent = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    await Promise.all(
      targets.slice(i, i + BATCH).map(async (f) => {
        const email = buildInviteEmail({ guardianName: f.name, url: `${APP_ORIGIN}/login?perfil=familia` });
        const result = await sendEmail({ to: f.email as string, ...email });
        if (!result.success) return;
        sent++;
        const { error } = await db
          .from("guardians")
          .update({ registration_invited_at: now.toISOString() })
          .in("id", f.guardianIds);
        if (error) console.error("[familias] convite enviado, mas não registrado:", error.message);
      }),
    );
  }

  revalidatePath("/gestor/cadastros/familias");
  return { success: true, sent, failed: targets.length - sent };
}
