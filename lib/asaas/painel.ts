// Só servidor. Dados do painel de recebimentos do particular: view de BI + faturas em aberto + saldo do Asaas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { asaas, carregarConfig } from "./client";
import { diasEntre } from "./regua-pure";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, "public", any>;

export type MesRecebimento = {
  competencia: string;
  emitido: number;
  recebido: number;
  em_aberto: number;
  em_atraso: number;
  faturas: number;
  dias_medios_pagamento: number | null;
  recebido_mes_anterior: number | null;
  emitido_mes_anterior: number | null;
  em_atraso_mes_anterior: number | null;
  dias_medios_mes_anterior: number | null;
};

export type Devedor = { paciente: string; total: number; faturas: number; diasEmAtraso: number };

export type Painel = {
  mes: MesRecebimento;
  historico: MesRecebimento[];
  aReceber: number;
  devedores: Devedor[];
  saldo: number | null;
};

const n = (v: unknown) => (v == null ? null : Number(v));

function normaliza(r: Record<string, unknown>): MesRecebimento {
  return {
    competencia: String(r.competencia),
    emitido: Number(r.emitido ?? 0),
    recebido: Number(r.recebido ?? 0),
    em_aberto: Number(r.em_aberto ?? 0),
    em_atraso: Number(r.em_atraso ?? 0),
    faturas: Number(r.faturas ?? 0),
    dias_medios_pagamento: n(r.dias_medios_pagamento),
    recebido_mes_anterior: n(r.recebido_mes_anterior),
    emitido_mes_anterior: n(r.emitido_mes_anterior),
    em_atraso_mes_anterior: n(r.em_atraso_mes_anterior),
    dias_medios_mes_anterior: n(r.dias_medios_mes_anterior),
  };
}

// O saldo muda pouco e cada consulta é uma ida ao Asaas: guarda 5 min por instância.
let cacheSaldo: { em: number; valor: number | null } | null = null;
async function saldoDoAsaas(): Promise<number | null> {
  if (cacheSaldo && Date.now() - cacheSaldo.em < 5 * 60_000) return cacheSaldo.valor;
  const cfg = await carregarConfig();
  const valor = cfg ? await asaas.saldo(cfg).then((r) => Number(r.balance), () => null) : null;
  cacheSaldo = { em: Date.now(), valor };
  return valor;
}

/** Devolve null se a view de BI ainda não existe no banco. Consultas independentes em paralelo. */
export async function carregarPainel(supabase: Db, hoje: string): Promise<Painel | null> {
  const [{ data: meses, error }, { data: abertas }, saldo] = await Promise.all([
    supabase.from("metabase_particular_recebimentos").select("*").eq("clinic_id", DEV_CLINIC_ID).order("competencia", { ascending: false }).limit(6),
    supabase
      .from("contract_invoices")
      .select("amount, due_date, status, patient_contracts!inner(clinic_id, plan_type, patients!inner(full_name))")
      .in("status", ["pendente", "atrasado"])
      .eq("patient_contracts.clinic_id", DEV_CLINIC_ID)
      .eq("patient_contracts.plan_type", "particular")
      .limit(500),
    saldoDoAsaas(),
  ]);
  if (error) return null;

  const historico = (meses ?? []).map(normaliza);
  const atual = hoje.slice(0, 7);
  const mes =
    historico.find((m) => m.competencia === atual) ??
    ({ competencia: atual, emitido: 0, recebido: 0, em_aberto: 0, em_atraso: 0, faturas: 0, dias_medios_pagamento: null, recebido_mes_anterior: historico[0]?.recebido ?? null, emitido_mes_anterior: historico[0]?.emitido ?? null, em_atraso_mes_anterior: historico[0]?.em_atraso ?? null, dias_medios_mes_anterior: historico[0]?.dias_medios_pagamento ?? null } satisfies MesRecebimento);

  const porPaciente = new Map<string, Devedor>();
  let aReceber = 0;
  for (const f of abertas ?? []) {
    aReceber += Number(f.amount);
    const atraso = diasEntre(f.due_date, hoje);
    if (atraso <= 0) continue;
    const nome = (f.patient_contracts as unknown as { patients: { full_name: string } }).patients.full_name;
    const d = porPaciente.get(nome) ?? { paciente: nome, total: 0, faturas: 0, diasEmAtraso: 0 };
    d.total += Number(f.amount);
    d.faturas += 1;
    d.diasEmAtraso = Math.max(d.diasEmAtraso, atraso);
    porPaciente.set(nome, d);
  }
  const devedores = [...porPaciente.values()].sort((a, b) => b.diasEmAtraso - a.diasEmAtraso || b.total - a.total).slice(0, 10);
  return { mes, historico, aReceber, devedores, saldo };
}
