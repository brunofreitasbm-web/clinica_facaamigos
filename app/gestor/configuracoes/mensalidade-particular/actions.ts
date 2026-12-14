"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

const falha = (error: string): ActionResult => ({ success: false, error });

/** Padrão da mensalidade particular: vencimento e desconto de pontualidade (o contrato pode abrir exceção). */
export async function salvarMensalidadeParticular(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return falha(staff.error);

  const vencimento = Number(formData.get("invoice_day"));
  const pctTexto = String(formData.get("desconto_pct") ?? "").trim().replace(",", ".");
  const limiteTexto = String(formData.get("desconto_ate_dia") ?? "").trim();
  const semDesconto = pctTexto === "" && limiteTexto === "";

  if (!Number.isInteger(vencimento) || vencimento < 1 || vencimento > 31) return falha("O vencimento precisa ser um dia de 1 a 31.");

  let pct: number | null = null;
  let limite: number | null = null;
  if (!semDesconto) {
    pct = Number(pctTexto);
    limite = Number(limiteTexto);
    if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return falha("O desconto precisa ser maior que 0% e menor que 100%.");
    if (!Number.isInteger(limite) || limite < 1 || limite > vencimento) {
      return falha(`O dia limite do desconto precisa ser de 1 até o dia do vencimento (${vencimento}).`);
    }
  }

  const admin = createAdminClient();
  const { error } = await admin.from("particular_billing_config").upsert({
    clinic_id: DEV_CLINIC_ID,
    invoice_day: vencimento,
    desconto_pct: pct,
    desconto_ate_dia: limite,
    updated_by: staff.userId,
    updated_at: new Date().toISOString(),
  });
  if (error) return falha("Não foi possível salvar. Tente de novo.");

  revalidatePath("/gestor/configuracoes/mensalidade-particular");
  revalidatePath("/supervisao/particulares");
  return { success: true };
}
