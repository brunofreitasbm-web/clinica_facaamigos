"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ActionResult } from "@/lib/action-result";
import { cancelarBoleto } from "@/lib/asaas/cobrar";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { nextCalendarDay, todayInTimeZone } from "@/lib/timezone";

/** Dá (ou desfaz) a baixa de uma sessão realizada de paciente particular. */
export async function setSessionSettled(appointmentId: string, settled: boolean): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: appt } = await admin
    .from("appointments")
    .select("id, status, patient_id, starts_at, patients!inner(clinic_id, patient_insurance!inner(is_private))")
    .eq("id", appointmentId)
    .eq("patients.clinic_id", DEV_CLINIC_ID)
    .eq("patients.patient_insurance.is_private", true)
    .maybeSingle();
  if (!appt) return { success: false, error: "Sessão de paciente particular não encontrada. Recarregue a página." };
  if (appt.status !== "realizada") return { success: false, error: "Só dá para dar baixa em sessão realizada." };

  const { error } = await admin
    .from("appointments")
    .update(
      settled
        ? { private_settled_at: new Date().toISOString(), private_settled_by: staff.userId }
        : { private_settled_at: null, private_settled_by: null },
    )
    .eq("id", appointmentId);
  if (error) return { success: false, error: "Não foi possível salvar. Tente de novo." };

  await cobrarSessaoAvulsa(appt.id, appt.patient_id, appt.starts_at, settled);

  revalidatePath("/supervisao/particulares");
  revalidatePath("/supervisao/contratos");
  return { success: true };
}

/**
 * Plano avulso (Encontro): cada sessão com baixa vira uma cobrança de vencimento em 3 dias (o cron do Asaas
 * emite o boleto). Desfazer a baixa cancela a cobrança ainda aberta. Pacote mensal não passa por aqui.
 */
async function cobrarSessaoAvulsa(appointmentId: string, patientId: string, startsAt: string, settled: boolean) {
  const db = createAdminClient();
  if (!settled) {
    const { data: aberta } = await db
      .from("contract_invoices")
      .select("id, asaas_payment_id")
      .eq("appointment_id", appointmentId)
      .in("status", ["pendente", "atrasado"])
      .maybeSingle();
    if (!aberta) return;
    await db.from("contract_invoices").update({ status: "cancelado" }).eq("id", aberta.id);
    await cancelarBoleto(aberta.asaas_payment_id);
    return;
  }
  const { data: contrato } = await db
    .from("patient_contracts")
    .select("id, monthly_fee, unit_price")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("patient_id", patientId)
    .eq("plan_type", "particular")
    .eq("billing_mode", "avulsa")
    .eq("status", "ativo")
    .limit(1)
    .maybeSingle();
  if (!contrato) return;
  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const data = new Date(startsAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: CLINIC_TIMEZONE });
  // O índice único por appointment_id garante uma cobrança por sessão: o clique duplo cai em conflito e é ignorado.
  await db.from("contract_invoices").insert({
      contract_id: contrato.id,
      appointment_id: appointmentId,
      due_date: nextCalendarDay(nextCalendarDay(nextCalendarDay(hoje))),
      amount: Number(contrato.unit_price ?? contrato.monthly_fee),
      status: "pendente",
      description: `Sessão avulsa — ${data}`,
  });
}
