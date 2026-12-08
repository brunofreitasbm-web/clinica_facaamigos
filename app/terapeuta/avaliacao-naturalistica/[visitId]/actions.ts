"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { requireStaff } from "@/lib/require-staff";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { concludeSeries, recordEntries, recordVisitAction } from "@/lib/playground/service";
import type { ActionResult } from "@/lib/action-result";

export type EntryDraft = {
  idempotencyKey: string;
  kind: "item" | "evolution";
  itemId: string | null;
  score: number | null;
  text: string | null;
  savedAt: string;
};

/**
 * O serviço usa o cliente admin, então o portão é aqui: avaliador, visita da clínica,
 * e o autor lido do perfil (nunca do navegador).
 */
async function gate(visitId: string) {
  const auth = await requireStaff(["terapeuta", "supervisor"]);
  if (!auth.ok) return { ok: false as const, error: auth.error };
  const supabase = await createClient();
  if (!(await canViewPlaygroundAssessments(supabase, auth.userId))) {
    return { ok: false as const, error: "Só avaliador aplica esta avaliação. Peça ao gestor para marcar você como avaliador." };
  }
  const admin = createAdminClient();
  const [{ data: profile }, { data: visit }] = await Promise.all([
    supabase.from("profiles").select("full_name, discipline, role, esdm_certified").eq("id", auth.userId).single(),
    admin.from("playground_visits").select("playground_series!inner(clinic_id)").eq("id", visitId).maybeSingle(),
  ]);
  const series = Array.isArray(visit?.playground_series) ? visit.playground_series[0] : visit?.playground_series;
  if (!profile || series?.clinic_id !== DEV_CLINIC_ID) return { ok: false as const, error: "Visita não encontrada." };
  return {
    ok: true as const,
    admin,
    userId: auth.userId,
    author: { employeeId: `profile:${auth.userId}`, name: profile.full_name, specialty: profile.discipline },
    canApplyEsdm: profile.role !== "terapeuta" || profile.esdm_certified === true,
  };
}

function refresh(visitId: string) {
  revalidatePath(`/terapeuta/avaliacao-naturalistica/${visitId}`);
  revalidatePath("/terapeuta");
  revalidatePath("/supervisao/playground");
}

export async function markVisit(visitId: string, action: "arrive" | "leave"): Promise<ActionResult> {
  const g = await gate(visitId);
  if (!g.ok) return { success: false, error: g.error };
  const now = new Date();
  const res = await recordVisitAction(g.admin, { visitId, action, employeeId: g.author.employeeId, at: now.toISOString() }, now);
  if (!res.ok) return { success: false, error: res.error };
  refresh(visitId);
  return { success: true };
}

/** Sem revalidar: a tela já mostra a nota; recarregar a cada toque travaria o tablet. */
export async function saveEntries(visitId: string, entries: EntryDraft[]): Promise<ActionResult> {
  const g = await gate(visitId);
  if (!g.ok) return { success: false, error: g.error };
  const res = await recordEntries(g.admin, { visitId, author: g.author, entries }, new Date(), {
    allowProtocol: (name) => name !== "esdm" || g.canApplyEsdm,
  });
  if (!res.ok) return { success: false, error: res.error };
  if (res.data.rejected.length > 0) return { success: false, error: res.data.rejected[0]!.error };
  return { success: true };
}

export async function concludeEvaluation(visitId: string): Promise<ActionResult> {
  const g = await gate(visitId);
  if (!g.ok) return { success: false, error: g.error };
  const now = new Date();
  const res = await concludeSeries(g.admin, { visitId, author: g.author, savedAt: now.toISOString() }, now, { assessedBy: g.userId });
  if (!res.ok) return { success: false, error: res.error };
  refresh(visitId);
  return { success: true };
}
