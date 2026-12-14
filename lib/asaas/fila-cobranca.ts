// Só servidor. Fila "Cobrar hoje": faturas particulares abertas que precisam de ação, por urgência.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { nextCalendarDay } from "@/lib/timezone";
import { urgenciaDaFatura, type GrupoUrgencia } from "./regua-pure";

export type ItemCobranca = {
  id: string;
  paciente: string;
  valor: number;
  vencimento: string;
  grupo: GrupoUrgencia;
  dias: number;
  temBoleto: boolean;
  erro: string | null;
  ultimoAviso: "whatsapp" | null;
  escalada: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, "public", any>;

/** Vencidas e que vencem em até 3 dias. Uma consulta para faturas e uma para avisos (sem N+1). */
export async function carregarFilaCobranca(supabase: Db, hoje: string): Promise<ItemCobranca[]> {
  let limite = hoje;
  for (let i = 0; i < 3; i++) limite = nextCalendarDay(limite);

  const { data: faturas } = await supabase
    .from("contract_invoices")
    .select("id, amount, due_date, status, asaas_payment_id, asaas_error, patient_contracts!inner(clinic_id, plan_type, patients!inner(full_name))")
    .in("status", ["pendente", "atrasado"])
    .lte("due_date", limite)
    .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
    .eq("patient_contracts.plan_type", "particular")
    .order("due_date")
    .limit(40);
  if (!faturas?.length) return [];

  const admin = createAdminClient() as Db;
  const { data: avisos } = await admin
    .from("invoice_reminders")
    .select("invoice_id, kind, status")
    .eq("status", "enviado")
    .in("invoice_id", faturas.map((f) => f.id));
  const enviados = new Set((avisos ?? []).map((a) => a.invoice_id));
  const escaladas = new Set((avisos ?? []).filter((a) => a.kind === "d+7_escalar").map((a) => a.invoice_id));

  return faturas
    .map((f) => {
      const u = urgenciaDaFatura({ due_date: f.due_date, status: f.status }, hoje);
      const pacientes = (f.patient_contracts as unknown as { patients: { full_name: string } }).patients;
      return {
        id: f.id,
        paciente: pacientes.full_name,
        valor: Number(f.amount),
        vencimento: f.due_date,
        grupo: u.grupo,
        dias: u.dias,
        peso: u.peso,
        temBoleto: !!f.asaas_payment_id,
        erro: f.asaas_error,
        ultimoAviso: enviados.has(f.id) ? ("whatsapp" as const) : null,
        escalada: escaladas.has(f.id),
      };
    })
    .sort((a, b) => a.peso - b.peso)
    .map((item) => item as ItemCobranca);
}
