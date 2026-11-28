// lib/require-guardian.ts
//
// Portão de papel das Server Actions da família (app/familia/actions.ts). Espelho de
// lib/require-staff.ts: a equipe NÃO passa aqui (a RLS de `has_patient_access(..., ['responsavel'])` já
// negaria, mas parte dessas ações usa service_role no storage antes da RLS, então o papel é conferido primeiro).
import { createClient } from "@/lib/supabase/server";
import { isGuardianProfile } from "@/lib/require-staff-pure";
import { STAFF_FORBIDDEN_ERROR, STAFF_SESSION_ERROR } from "@/lib/require-staff";

export type GuardianContext = { ok: true; userId: string } | { ok: false; error: string };

export async function requireGuardian(): Promise<GuardianContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: STAFF_SESSION_ERROR };

  const { data: profile } = await supabase.from("profiles").select("role, active").eq("id", user.id).maybeSingle();
  if (!isGuardianProfile(profile)) return { ok: false, error: STAFF_FORBIDDEN_ERROR };
  return { ok: true, userId: user.id };
}
