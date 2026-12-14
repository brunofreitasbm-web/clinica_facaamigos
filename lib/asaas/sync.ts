// Só servidor. Aplica na fatura o que o Asaas informou (webhook ou reconciliação), sem regredir fatura paga.
import { createAdminClient } from "@/lib/supabase/admin";
import { valorNaData } from "@/lib/particular-desconto-pure";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { metodoPago, podeMudar, type FaturaStatus } from "./pure";

const hojeBR = () => todayInTimeZone(CLINIC_TIMEZONE);
const admin = () => createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function aplicarStatus(
  asaasPaymentId: string,
  novo: FaturaStatus,
  extra: { billingType?: string; asaasStatus?: string; paymentDate?: string | null },
): Promise<"mudou" | "ignorado"> {
  const db = admin();
  const { data: fatura } = await db.from("contract_invoices").select("id, status, amount, desconto_pct, desconto_ate").eq("asaas_payment_id", asaasPaymentId).maybeSingle();
  if (!fatura || !podeMudar(fatura.status, novo)) return "ignorado";
  const { error } = await db
    .from("contract_invoices")
    .update({
      status: novo,
      ...(extra.asaasStatus && { asaas_status: extra.asaasStatus }),
      ...(novo === "pago" && {
        paid_at: extra.paymentDate ? `${extra.paymentDate}T12:00:00-03:00` : new Date().toISOString(),
        paid_method: metodoPago(extra.billingType),
        paid_by_name: "Asaas (automático)",
        // Valor esperado na data do pagamento (com desconto até o limite); o Asaas cobra o mesmo cálculo.
        paid_amount: valorNaData(Number(fatura.amount), fatura.desconto_pct == null ? null : Number(fatura.desconto_pct), fatura.desconto_ate, (extra.paymentDate ?? hojeBR())),
      }),
    })
    .eq("id", fatura.id)
    .eq("status", fatura.status); // só grava se ninguém mudou no meio (webhook x tick)
  if (error) throw new Error(error.message);
  return "mudou";
}
