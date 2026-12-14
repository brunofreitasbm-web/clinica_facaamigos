"use server";

import { revalidatePath } from "next/cache";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { todayInTimeZone } from "@/lib/timezone";
import type { ActionResult } from "@/lib/action-result";
import { emitirBoleto } from "@/lib/asaas/cobrar";
import { enviarAviso } from "@/lib/asaas/avisar";
import { diasEntre, type Aviso } from "@/lib/asaas/regua-pure";

/** Ação primária da fila "Cobrar hoje": gera o boleto se faltar e manda o link ao responsável por WhatsApp. */
export async function reenviarLink(invoiceId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const admin = createAdminClient();
  const { data: fatura } = await admin
    .from("contract_invoices")
    .select("id, due_date, asaas_payment_id, patient_contracts!inner(clinic_id)")
    .eq("id", invoiceId)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!fatura) return { success: false, error: "Fatura não encontrada." };

  if (!fatura.asaas_payment_id) {
    const g = await emitirBoleto(invoiceId);
    if (!g.ok) return { success: false, error: g.erro };
  }

  const dias = diasEntre(todayInTimeZone(CLINIC_TIMEZONE), fatura.due_date);
  const tipo: Aviso = dias < 0 ? "d+1" : dias <= 3 ? "d-3" : "emitida";
  const r = await enviarAviso(invoiceId, tipo, { forcar: true });
  if (!r.ok) return { success: false, error: r.erro };

  revalidatePath("/supervisao");
  return { success: true };
}
