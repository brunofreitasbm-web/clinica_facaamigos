"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { podeReceberIncentivo } from "@/lib/incentivo/acesso-pure";
import { clienteIncentivo, campanhaAtiva, hojeNaClinica, mesesFechados, rodarApuracao, type Supabase } from "@/lib/incentivo/dados";
import { competenciaAberta, lerPercentual } from "@/lib/incentivo/formularios";
import { requireStaff } from "@/lib/require-staff";

const HOME = "/gestor/incentivo";
const CONFIG = `${HOME}/configuracoes`;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const texto = (f: FormData, n: string) => String(f.get(n) ?? "").replace(/\s+/g, " ").trim();

function voltar(rota: string, erro: string): never {
  redirect(`${rota}?erro=${encodeURIComponent(erro)}`);
}

/** Só o gestor mexe no incentivo; a RLS confere de novo no banco. */
async function gestor(rota: string) {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) voltar(rota, staff.error);
  return clienteIncentivo();
}

/** O menu só oferece supervisor e terapeuta; confere de novo porque a ação aceita POST direto. */
async function exigirParticipante(supabase: Supabase, profileId: string) {
  const { data } = await supabase.from("profiles").select("role").eq("id", profileId).maybeSingle();
  if (!podeReceberIncentivo(data?.role)) voltar(CONFIG, "Escolha um supervisor ou terapeuta.");
}

function terminou(rota: string) {
  revalidatePath(HOME);
  revalidatePath(CONFIG);
  redirect(rota);
}

// ------------------------------------------------------------ campanha

export async function salvarCampanha(form: FormData) {
  const supabase = await gestor(CONFIG);
  const id = texto(form, "id");
  const nome = texto(form, "name");
  const inicio = texto(form, "starts_on");
  const fim = texto(form, "ends_on");
  const primeira = lerPercentual(texto(form, "first_installment"));
  const meta = lerPercentual(texto(form, "attendance_target"));
  const dia = texto(form, "pay_day");
  const payDay = dia === "" ? null : Number(dia);
  if (!nome) voltar(CONFIG, "Dê um nome à campanha.");
  if (payDay !== null && !(Number.isInteger(payDay) && payDay >= 1 && payDay <= 31)) voltar(CONFIG, "O dia do pagamento deve ficar entre 1 e 31.");

  if (id) {
    // Depois de criada, só nome e dia de pagamento mudam: as regras já valem para lançamentos feitos.
    const { error } = await supabase.from("incentive_campaigns").update({ name: nome, pay_day: payDay }).eq("id", id);
    if (error) voltar(CONFIG, "Não foi possível salvar a campanha. Tente de novo.");
  } else {
    if (!DATA.test(inicio) || !DATA.test(fim) || fim < inicio) voltar(CONFIG, "Informe o início e o fim; o fim não pode ser antes do início.");
    if (primeira === null) voltar(CONFIG, "Informe quanto da parcela sai com o pagamento confirmado (de 0 a 100%).");
    if (meta === null) voltar(CONFIG, "Informe a meta de presença (de 0 a 100%).");
    // Uma campanha ativa por vez.
    await supabase.from("incentive_campaigns").update({ active: false }).eq("active", true);
    const { error } = await supabase.from("incentive_campaigns").insert({
      clinic_id: DEV_CLINIC_ID, name: nome, starts_on: inicio, ends_on: fim,
      first_installment_bp: primeira, attendance_target_bp: meta, pay_day: payDay,
    });
    if (error) voltar(CONFIG, "Não foi possível criar a campanha. Tente de novo.");
  }
  terminou(CONFIG);
}

// ------------------------------------------------------------ funções e pessoas

export async function salvarFuncao(form: FormData) {
  const supabase = await gestor(CONFIG);
  const id = texto(form, "id");
  const nome = texto(form, "name");
  const percentual = lerPercentual(texto(form, "percent"));
  const escopo = texto(form, "scope") === "paciente" ? "paciente" : "clinica";
  if (!nome) voltar(CONFIG, "Dê um nome à função.");
  if (percentual === null) voltar(CONFIG, "Informe o percentual da função, de 0 a 100% (ex.: 2,5).");
  const dados = { name: nome, description: texto(form, "description") || null, percent_bp: percentual, scope: escopo };

  if (id) {
    const { error } = await supabase.from("incentive_roles").update(dados).eq("id", id);
    if (error) voltar(CONFIG, "Não foi possível salvar a função. Tente de novo.");
  } else {
    const { error } = await supabase.from("incentive_roles").insert({ ...dados, clinic_id: DEV_CLINIC_ID });
    if (error) voltar(CONFIG, error.code === "23505" ? "Já existe uma função com esse nome." : "Não foi possível criar a função. Tente de novo.");
  }
  terminou(CONFIG);
}

export async function alternarFuncao(form: FormData) {
  const supabase = await gestor(CONFIG);
  const id = texto(form, "id");
  if (!UUID.test(id)) voltar(CONFIG, "Função não encontrada.");
  const { error } = await supabase.from("incentive_roles").update({ active: texto(form, "active") === "true" }).eq("id", id);
  if (error) voltar(CONFIG, "Não foi possível alterar a função. Tente de novo.");
  terminou(CONFIG);
}

/** Quem ocupa a função da clínica. Trocar encerra a pessoa anterior; o que já foi lançado não muda. */
export async function definirPessoaDaFuncao(form: FormData) {
  const supabase = await gestor(CONFIG);
  const roleId = texto(form, "role_id");
  const profileId = texto(form, "profile_id");
  if (!UUID.test(roleId)) voltar(CONFIG, "Função não encontrada.");
  if (UUID.test(profileId)) await exigirParticipante(supabase, profileId);
  const desativa = await supabase.from("incentive_role_members").update({ active: false }).eq("role_id", roleId).eq("active", true);
  if (desativa.error) voltar(CONFIG, "Não foi possível trocar a pessoa. Tente de novo.");
  if (UUID.test(profileId)) {
    const volta = await supabase.from("incentive_role_members").update({ active: true }).eq("role_id", roleId).eq("profile_id", profileId).select("id");
    if (volta.error) voltar(CONFIG, "Não foi possível trocar a pessoa. Tente de novo.");
    if ((volta.data ?? []).length === 0) {
      const { error } = await supabase.from("incentive_role_members").insert({ clinic_id: DEV_CLINIC_ID, role_id: roleId, profile_id: profileId });
      if (error) voltar(CONFIG, "Não foi possível trocar a pessoa. Tente de novo.");
    }
  }
  terminou(CONFIG);
}

// ------------------------------------------------------------ pacientes marcados

/** Marca ou desmarca o paciente no programa. Marcar vale a partir de hoje; desmarcar encerra, não apaga. */
export async function alternarPaciente(form: FormData) {
  const supabase = await gestor(CONFIG);
  const pacienteId = texto(form, "patient_id");
  const marcar = texto(form, "marcar") === "true";
  if (!UUID.test(pacienteId)) voltar(CONFIG, "Paciente não encontrado.");
  const campanha = await campanhaAtiva(supabase);
  if (!campanha) voltar(CONFIG, "Crie a campanha antes de marcar pacientes.");
  const hoje = hojeNaClinica();

  if (marcar) {
    const { error } = await supabase.from("incentive_enrollments").insert({
      clinic_id: DEV_CLINIC_ID, campaign_id: campanha.id, patient_id: pacienteId, starts_on: hoje,
    });
    if (error && error.code !== "23505") voltar(CONFIG, "Não foi possível marcar o paciente. Tente de novo.");
  } else {
    const { error } = await supabase
      .from("incentive_enrollments")
      .update({ ends_on: hoje, change_reason: "Retirado do programa." })
      .eq("campaign_id", campanha.id).eq("patient_id", pacienteId).is("ends_on", null);
    if (error) voltar(CONFIG, "Não foi possível retirar o paciente. Tente de novo.");
  }
  terminou(`${CONFIG}#pacientes`);
}

/** Responsável de uma função "por paciente", escolhido no próprio item. */
export async function definirResponsavel(form: FormData) {
  const supabase = await gestor(CONFIG);
  const marcacaoId = texto(form, "enrollment_id");
  const roleId = texto(form, "role_id");
  const profileId = texto(form, "profile_id");
  if (!UUID.test(marcacaoId) || !UUID.test(roleId)) voltar(CONFIG, "Marcação não encontrada.");
  if (UUID.test(profileId)) await exigirParticipante(supabase, profileId);
  const apaga = await supabase.from("incentive_enrollment_people").delete().eq("enrollment_id", marcacaoId).eq("role_id", roleId);
  if (apaga.error) voltar(CONFIG, "Não foi possível salvar o responsável. Tente de novo.");
  if (UUID.test(profileId)) {
    const { error } = await supabase.from("incentive_enrollment_people").insert({ clinic_id: DEV_CLINIC_ID, enrollment_id: marcacaoId, role_id: roleId, profile_id: profileId });
    if (error) voltar(CONFIG, "Não foi possível salvar o responsável. Tente de novo.");
  }
  terminou(`${CONFIG}#pacientes`);
}

// ------------------------------------------------------------ apuração, fechamento e pagamento

/** Atualiza o incentivo com o que já aconteceu (pagamentos e presença). Pode rodar sempre. */
export async function atualizarIncentivo(): Promise<number> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return 0;
  const novos = await rodarApuracao(await clienteIncentivo());
  if (novos > 0) revalidatePath(HOME);
  return novos;
}

export async function fecharMes(form: FormData) {
  const supabase = await gestor(HOME);
  const competencia = texto(form, "competence");
  if (!DATA.test(competencia) || !competencia.endsWith("-01")) voltar(HOME, "Mês inválido.");
  const fechadas = await mesesFechados(supabase);
  if (fechadas.includes(competencia)) voltar(HOME, "Esse mês já está fechado.");
  if (competencia !== competenciaAberta(hojeNaClinica(), fechadas)) voltar(HOME, "Feche os meses em ordem: este ainda não é o próximo.");

  await rodarApuracao(supabase);
  const { data, error } = await supabase.from("incentive_entries").select("profile_id, amount_cents").eq("competence", competencia);
  if (error) voltar(HOME, "Não foi possível fechar o mês. Tente de novo.");
  const porPessoa: Record<string, number> = {};
  for (const l of data as { profile_id: string; amount_cents: number }[]) porPessoa[l.profile_id] = (porPessoa[l.profile_id] ?? 0) + l.amount_cents;
  const fecha = await supabase.from("incentive_closings").insert({
    clinic_id: DEV_CLINIC_ID, competence: competencia,
    summary: { total_cents: Object.values(porPessoa).reduce((s, v) => s + v, 0), por_pessoa: porPessoa },
  });
  if (fecha.error) voltar(HOME, "Não foi possível fechar o mês. Tente de novo.");
  terminou(`${HOME}?mes=${competencia}`);
}

export async function registrarPagamento(form: FormData) {
  const competencia = texto(form, "competence");
  const volta = `${HOME}?mes=${competencia}`;
  const supabase = await gestor(volta);
  const profileId = texto(form, "profile_id");
  const valor = Number(texto(form, "amount_cents"));
  if (!DATA.test(competencia) || !UUID.test(profileId) || !Number.isInteger(valor) || valor <= 0) voltar(volta, "Pagamento inválido.");
  const { error } = await supabase.from("incentive_payments").insert({
    clinic_id: DEV_CLINIC_ID, competence: competencia, profile_id: profileId, amount_cents: valor, paid_on: hojeNaClinica(),
  });
  if (error) voltar(volta, error.code === "23505" ? "Esse pagamento já foi registrado." : "Não foi possível registrar o pagamento. Atualize a página e tente de novo.");
  terminou(volta);
}
