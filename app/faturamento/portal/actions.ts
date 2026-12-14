"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { robotAdmin } from "@/lib/portal-robot";
import { billingUser, loadBillingBoard } from "@/lib/portal-billing";
import { BILLING_PORTAL } from "@/lib/portal-billing-pure";

type Fail = { success: false; error: string };
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Põe na fila do robô a cobrança das guias prontas do mês (todas, ou só as pedidas).
 * O pedido é montado aqui, do banco, na hora: a tela só diz quais guias e o modo.
 * "simular" faz os 6 passos e para no Resumo sem salvar.
 */
export async function requestPortalBilling(
  month: string,
  mode: "simular" | "autorizar",
  authorizationIds?: string[],
): Promise<{ success: true; queued: number; skipped: number } | Fail> {
  if (!MONTH_RE.test(month)) return { success: false, error: "Mês inválido." };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) return { success: false, error: "Só o faturamento ou o gestor pode pedir a cobrança." };

  const board = await loadBillingBoard(me.clinicId, month);
  const wanted = authorizationIds ? new Set(authorizationIds) : null;
  const ready = board.guides.filter((g) => g.state.kind === "pronta" && g.payload && (!wanted || wanted.has(g.authorizationId)));
  if (ready.length === 0) return { success: false, error: "Nenhuma guia pronta para cobrar neste mês." };

  const admin = robotAdmin();
  const results = await Promise.all(
    ready.map((g) =>
      admin.from("portal_robot_jobs").insert({
        clinic_id: me.clinicId,
        authorization_id: g.authorizationId,
        patient_id: null,
        portal: BILLING_PORTAL,
        mode,
        payload: g.payload,
        requested_by: me.userId,
      }),
    ),
  );
  // Um pedido aberto por guia (índice do banco): o que já estava na fila só não duplica.
  const queued = results.filter((r) => !r.error).length;
  for (const r of results) if (r.error && r.error.code !== "23505") console.error("[portal-billing] insert", r.error);
  revalidatePath("/faturamento/portal");
  if (queued === 0) return { success: false, error: "Não foi possível pôr as guias na fila do robô. Tente de novo." };
  return { success: true, queued, skipped: ready.length - queued };
}

/** Tira da fila um pedido de cobrança que o robô ainda não começou. */
export async function cancelPortalBilling(jobId: string): Promise<{ success: true } | Fail> {
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) return { success: false, error: "Só o faturamento ou o gestor pode mexer na cobrança." };
  const { data, error } = await robotAdmin()
    .from("portal_robot_jobs")
    .update({ status: "cancelado", finished_at: new Date().toISOString(), error: "Cancelado pelo faturamento." })
    .eq("id", jobId)
    .eq("clinic_id", me.clinicId)
    .eq("portal", BILLING_PORTAL)
    .eq("status", "na_fila")
    .select("id");
  if (error) return { success: false, error: "Não foi possível cancelar. Tente de novo." };
  if (!data?.length) return { success: false, error: "O robô já começou esta cobrança." };
  revalidatePath("/faturamento/portal");
  return { success: true };
}
