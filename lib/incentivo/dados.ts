// Só servidor: lê o que o Incentivo precisa e grava os lançamentos que a apuração (função pura) manda.
// A leitura de contratos e faturas é do gestor (RLS), então a apuração roda só com o gestor logado.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { civilDateInTimeZone, todayInTimeZone } from "@/lib/timezone";
import { apurar, type CobrancaApuracao, type Inclusao, type Lancamento } from "./apurar";
import { competenciaAberta, mesDe } from "./formularios";
import { reaisParaCentavos } from "./moeda";
import type { Atribuicao } from "./motor";

// As tabelas do incentivo ainda não estão em lib/database.types.ts (gerado depois que a migration for aplicada);
// até lá o cliente é solto e os formatos ficam nas interfaces deste arquivo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Supabase = SupabaseClient<any, "public", any>;

export async function clienteIncentivo(): Promise<Supabase> {
  return (await createClient()) as unknown as Supabase;
}

export interface Campanha {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  first_installment_bp: number;
  attendance_target_bp: number;
  pay_day: number | null;
  active: boolean;
}
export interface Funcao {
  id: string;
  name: string;
  description: string | null;
  percent_bp: number;
  scope: "clinica" | "paciente";
  position: number;
  active: boolean;
}
export interface Membro { id: string; role_id: string; profile_id: string; active: boolean }
export interface Marcacao { id: string; campaign_id: string; patient_id: string; starts_on: string; ends_on: string | null }
export interface PessoaDaMarcacao { enrollment_id: string; role_id: string; profile_id: string }
export interface Entrada {
  id: string;
  charge_id: string;
  patient_id: string;
  role_id: string;
  profile_id: string;
  installment: 0 | 1 | 2;
  kind: "normal" | "ajuste";
  percent_bp: number;
  base_cents: number;
  total_cents: number;
  amount_cents: number;
  competence: string;
}

export const COLUNAS_ENTRADA =
  "id, charge_id, patient_id, role_id, profile_id, installment, kind, percent_bp, base_cents, total_cents, amount_cents, competence";

const lanca = <T>(r: { data: T | null; error: unknown }, msg: string): T => {
  if (r.error || r.data === null) throw new Error(msg);
  return r.data;
};

export const hojeNaClinica = () => todayInTimeZone(CLINIC_TIMEZONE);

export async function mesesFechados(supabase: Supabase): Promise<string[]> {
  const r = await supabase.from("incentive_closings").select("competence");
  return lanca(r, "Não foi possível carregar os meses fechados.").map((l: { competence: string }) => l.competence);
}

export async function campanhaAtiva(supabase: Supabase): Promise<Campanha | null> {
  const r = await supabase
    .from("incentive_campaigns")
    .select("id, name, starts_on, ends_on, first_installment_bp, attendance_target_bp, pay_day, active")
    .eq("active", true)
    .order("starts_on", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (r.error) throw new Error("Não foi possível carregar a campanha.");
  return (r.data as Campanha | null) ?? null;
}

export async function carregarConfiguracao(supabase: Supabase, campanhaId: string | null) {
  const [funcoes, membros, marcacoes] = await Promise.all([
    supabase.from("incentive_roles").select("id, name, description, percent_bp, scope, position, active").order("position").order("name"),
    supabase.from("incentive_role_members").select("id, role_id, profile_id, active").eq("active", true),
    campanhaId
      ? supabase.from("incentive_enrollments").select("id, campaign_id, patient_id, starts_on, ends_on").eq("campaign_id", campanhaId)
      : Promise.resolve({ data: [] as Marcacao[], error: null }),
  ]);
  const ids = (lanca(marcacoes, "Não foi possível carregar os pacientes marcados.") as Marcacao[]).map((m) => m.id);
  const pessoas = ids.length
    ? await supabase.from("incentive_enrollment_people").select("enrollment_id, role_id, profile_id").in("enrollment_id", ids)
    : { data: [] as PessoaDaMarcacao[], error: null };
  return {
    funcoes: lanca(funcoes, "Não foi possível carregar as funções.") as Funcao[],
    membros: lanca(membros, "Não foi possível carregar as pessoas das funções.") as Membro[],
    marcacoes: marcacoes.data as Marcacao[],
    pessoasDaMarcacao: lanca(pessoas, "Não foi possível carregar os responsáveis.") as PessoaDaMarcacao[],
  };
}

/**
 * Apura e grava o que ainda não foi lançado. Seguro rodar quantas vezes quiser: a regra é idempotente
 * e o banco recusa lançamento repetido. Devolve quantos lançamentos novos nasceram.
 *
 * No FaçaAmigos a mensalidade é a fatura do contrato particular (contract_invoices): a competência é o
 * mês do vencimento e o recebido é o valor da fatura paga. A agenda não tem "falta justificada", então
 * toda falta conta contra a meta; cancelamento e remarcação não entram na conta.
 */
export async function rodarApuracao(supabase: Supabase): Promise<number> {
  const campanha = await campanhaAtiva(supabase);
  if (!campanha) return 0;
  const cfg = await carregarConfiguracao(supabase, campanha.id);
  if (cfg.marcacoes.length === 0) return 0;

  const hoje = hojeNaClinica();
  const abertaMes = competenciaAberta(hoje, await mesesFechados(supabase));
  const pacientes = [...new Set(cfg.marcacoes.map((m) => m.patient_id))];

  const contratos = lanca(
    await supabase.from("patient_contracts").select("id, patient_id, sessions_per_month").eq("plan_type", "particular").in("patient_id", pacientes),
    "Não foi possível carregar os contratos.",
  ) as { id: string; patient_id: string; sessions_per_month: number | null }[];
  if (contratos.length === 0) return 0;

  const faturas = lanca(
    await supabase.from("contract_invoices").select("id, contract_id, due_date, amount, status, paid_at").in("contract_id", contratos.map((c) => c.id)).in("status", ["pago", "cancelado"]),
    "Não foi possível carregar as mensalidades.",
  ) as { id: string; contract_id: string; due_date: string; amount: number | string; status: "pago" | "cancelado"; paid_at: string | null }[];
  if (faturas.length === 0) return 0;

  const [existentes, atendimentos] = await Promise.all([
    supabase.from("incentive_entries").select(COLUNAS_ENTRADA).eq("campaign_id", campanha.id),
    supabase.from("appointments").select("patient_id, starts_at, status").in("patient_id", pacientes).eq("status", "realizada")
      .gte("starts_at", `${faturas.map((f) => mesDe(f.due_date)).sort()[0]}T00:00:00Z`),
  ]);
  const atend = lanca(atendimentos, "Não foi possível carregar a presença.") as { patient_id: string; starts_at: string }[];
  const contratoPorId = new Map(contratos.map((c) => [c.id, c]));

  const cobrancas: CobrancaApuracao[] = faturas.map((f) => {
    const c = contratoPorId.get(f.contract_id)!;
    const competencia = mesDe(f.due_date);
    const pagoEm = f.paid_at ? civilDateInTimeZone(new Date(f.paid_at), CLINIC_TIMEZONE) : null;
    return {
      id: f.id,
      pacienteId: c.patient_id,
      competencia,
      status: f.status === "pago" ? "pago" : "cancelada",
      recebidoCents: f.status === "pago" ? reaisParaCentavos(f.amount) : 0,
      pagoEm,
      contratadas: c.sessions_per_month ?? 0,
      realizadas: atend.filter((a) => a.patient_id === c.patient_id && mesDe(civilDateInTimeZone(new Date(a.starts_at), CLINIC_TIMEZONE)) === competencia).length,
      justificadas: 0,
    };
  });

  const inclusoes: Inclusao[] = cfg.marcacoes.map((m) => ({ pacienteId: m.patient_id, desde: m.starts_on, ate: m.ends_on }));
  const atribuicoes: Atribuicao[] = [];
  for (const f of cfg.funcoes.filter((x) => x.active)) {
    if (f.scope === "clinica") {
      const membro = cfg.membros.find((m) => m.role_id === f.id);
      if (!membro) continue;
      for (const p of pacientes) atribuicoes.push({ pacienteId: p, funcaoId: f.id, pessoaId: membro.profile_id, percentBp: f.percent_bp });
    } else {
      // A marcação mais recente do paciente decide quem é o responsável da função.
      const porPaciente = new Map<string, Atribuicao>();
      for (const m of [...cfg.marcacoes].sort((a, b) => a.starts_on.localeCompare(b.starts_on))) {
        const pessoa = cfg.pessoasDaMarcacao.find((p) => p.enrollment_id === m.id && p.role_id === f.id);
        if (pessoa) porPaciente.set(m.patient_id, { pacienteId: m.patient_id, funcaoId: f.id, pessoaId: pessoa.profile_id, percentBp: f.percent_bp });
      }
      atribuicoes.push(...porPaciente.values());
    }
  }

  const lancamentos: Lancamento[] = (lanca(existentes, "Não foi possível carregar os lançamentos.") as Entrada[]).map((e) => ({
    cobrancaId: e.charge_id, pacienteId: e.patient_id, funcaoId: e.role_id, pessoaId: e.profile_id,
    parcela: e.installment, tipo: e.kind, percentBp: e.percent_bp, baseCents: e.base_cents,
    totalCents: e.total_cents, valorCents: e.amount_cents, competencia: e.competence,
  }));

  const novos = apurar({
    campanha: { inicio: campanha.starts_on, fim: campanha.ends_on, primeiraBp: campanha.first_installment_bp, metaBp: campanha.attendance_target_bp },
    hoje, competenciaAberta: abertaMes, cobrancas, inclusoes, atribuicoes, lancamentos,
  });
  if (novos.length === 0) return 0;

  const { error } = await supabase.from("incentive_entries").insert(
    novos.map((n) => ({
      clinic_id: DEV_CLINIC_ID, campaign_id: campanha.id, charge_id: n.cobrancaId, patient_id: n.pacienteId,
      role_id: n.funcaoId, profile_id: n.pessoaId, installment: n.parcela, kind: n.tipo,
      percent_bp: n.percentBp, base_cents: n.baseCents, total_cents: n.totalCents,
      amount_cents: n.valorCents, competence: n.competencia,
    })),
  );
  // 23505: outra apuração gravou ao mesmo tempo; o resultado é o mesmo, então segue.
  if (error && error.code !== "23505") throw new Error("Não foi possível atualizar o incentivo. Tente de novo.");
  return error ? 0 : novos.length;
}

