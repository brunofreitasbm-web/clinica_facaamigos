"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { robotAdmin } from "@/lib/portal-robot";
import { billingUser, loadBillingBoard, loadTherapist, resolveManualGuides } from "@/lib/portal-billing";
import { BILLING_PORTAL, billingProfessional, manualBillingPayload, parseGuideNumbers } from "@/lib/portal-billing-pure";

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

const MAX_MANUAL = 40;

/**
 * Cobrança pelo número da guia (guias impressas): para cada número, acha a guia no CRM e põe na fila
 * do robô, que cobra todas as sessões executadas que o portal trouxer, com um profissional — o
 * escolhido na tela ou, sem escolha, quem atendeu as sessões dessa guia no CRM.
 * Devolve os números que não deu para pedir, cada um com o motivo e o que fazer.
 */
export async function requestManualBilling(
  text: string,
  professionalId: string,
  mode: "simular" | "autorizar",
): Promise<{ success: true; queued: number; problems: { number: string; text: string }[] } | Fail> {
  const numbers = parseGuideNumbers(text);
  if (numbers.length === 0) return { success: false, error: "Digite o número de pelo menos uma guia." };
  if (numbers.length > MAX_MANUAL) return { success: false, error: `Mande no máximo ${MAX_MANUAL} guias por vez.` };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) return { success: false, error: "Só o faturamento ou o gestor pode pedir a cobrança." };

  const [guides, chosen] = await Promise.all([
    resolveManualGuides(me.clinicId, numbers),
    professionalId ? loadTherapist(me.clinicId, professionalId) : Promise.resolve(null),
  ]);
  if (professionalId && !chosen) return { success: false, error: "Profissional não encontrado. Escolha de novo na lista." };

  const problems: { number: string; text: string }[] = [];
  const inserts: Record<string, unknown>[] = [];
  for (const g of guides) {
    if (!g.authorization) {
      // Guia que ainda não está no CRM: o robô acha pelo número digitado; o profissional vem da escolha.
      const prof = chosen ? billingProfessional(chosen, null) : null;
      if (!prof) {
        problems.push({ number: g.number, text: "não está no CRM: escolha o profissional para cobrar mesmo assim" });
        continue;
      }
      if (!prof.ok) {
        problems.push({ number: g.number, text: prof.error });
        continue;
      }
      inserts.push({
        clinic_id: me.clinicId,
        authorization_id: null,
        patient_id: null,
        portal: BILLING_PORTAL,
        mode,
        payload: manualBillingPayload({ typedNumber: g.number, authorization: null, providerGuide: null, professional: prof.professional }),
        requested_by: me.userId,
      });
      continue;
    }
    if (g.openJob) {
      problems.push({ number: g.number, text: "já está na fila do robô" });
      continue;
    }
    const therapist = chosen ?? (g.therapists.length === 1 ? g.therapists[0] : null);
    if (!therapist) {
      problems.push({
        number: g.number,
        text:
          g.therapists.length > 1
            ? `tem sessões de ${g.therapists.map((t) => t.name.split(" ")[0]).join(" e ")}: escolha o profissional`
            : "o CRM não tem sessão realizada nessa guia: escolha o profissional",
      });
      continue;
    }
    const prof = billingProfessional(therapist, null);
    if (!prof.ok) {
      problems.push({ number: g.number, text: prof.error });
      continue;
    }
    inserts.push({
      clinic_id: me.clinicId,
      authorization_id: g.authorization.id,
      patient_id: null,
      portal: BILLING_PORTAL,
      mode,
      payload: manualBillingPayload({ typedNumber: g.number, authorization: g.authorization, providerGuide: g.providerGuide, professional: prof.professional }),
      requested_by: me.userId,
    });
  }

  const admin = robotAdmin();
  const results = await Promise.all(inserts.map((row) => admin.from("portal_robot_jobs").insert(row)));
  let queued = 0;
  results.forEach((r, i) => {
    if (!r.error) queued++;
    else {
      const number = String((inserts[i].payload as { typed_number?: string }).typed_number ?? "");
      const text =
        r.error.code === "23505"
          ? "já está na fila do robô"
          : r.error.code === "23514"
            ? "não está no CRM, e cobrar guia fora do CRM ainda não foi liberado no sistema: registre a guia na ficha do paciente"
            : "não foi possível pôr na fila; tente de novo";
      problems.push({ number, text });
      if (r.error.code !== "23505" && r.error.code !== "23514") console.error("[portal-billing] manual insert", r.error);
    }
  });
  if (queued > 0) revalidatePath("/faturamento/portal");
  return { success: true, queued, problems };
}
