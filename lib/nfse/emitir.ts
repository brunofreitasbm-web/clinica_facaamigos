// Só servidor: junta os dados da fatura, envia a DPS e guarda o resultado em nfse_docs.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { decifrar } from "./config";
import { descricaoDoServico } from "./descricao";
import { abrirCertificado, AMBIENTE, assinarDps, montarDps } from "./dps";
import { transmitir, type Resposta } from "./transporte";

// nfse_docs ainda não está em lib/database.types.ts (gerado depois que a migration for aplicada).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supabase = SupabaseClient<any, "public", any>;

export type ResultadoEmissao = { success: true } | { success: false; error: string; pacienteId?: string; configurar?: boolean };

const falha = (error: string, pacienteId?: string): ResultadoEmissao => ({ success: false, error, pacienteId });

export async function emitirNota(supabase: Supabase, faturaId: string): Promise<ResultadoEmissao> {
  const { data: config } = await supabase
    .from("nfse_config")
    .select("codigo_servico, opcao_simples, municipio_ibge, serie, certificado_cifrado")
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!config) return { success: false, error: "Falta configurar a nota fiscal (gestor: Configurações, Nota Fiscal).", configurar: true };
  // Em consultas separadas: colunas novas que o banco ainda não tenha não impedem a leitura do resto.
  const [{ data: tributos }, { data: servico }] = await Promise.all([
    supabase.from("nfse_config").select("aliquota_simples").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
    supabase.from("nfse_config").select("codigo_municipal, codigo_nbs, descricao_servico").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
  ]);
  const aliquotaSimples = Number(tributos?.aliquota_simples) || null;
  if (config.opcao_simples === "3" && !aliquotaSimples) return { success: false, error: "Falta a alíquota do Simples (gestor: Configurações, Nota Fiscal).", configurar: true };

  const { data: fatura } = await supabase
    .from("contract_invoices")
    .select("id, amount, status, due_date, paid_at, patient_contracts!inner(patient_id, plan_type, patients(full_name))")
    .eq("id", faturaId)
    .maybeSingle();
  if (!fatura) return falha("Fatura não encontrada.");
  const contrato = fatura.patient_contracts as unknown as { patient_id: string; plan_type: string; patients: { full_name: string } };
  if (fatura.status !== "pago") return falha("Marque a fatura como paga antes de emitir a nota.");
  if (contrato.plan_type !== "particular") return falha("Por enquanto a nota sai só para plano particular.");

  const [responsaveisR, clinicaR, notaR] = await Promise.all([
    supabase.from("guardians").select("full_name, cpf").eq("patient_id", contrato.patient_id).eq("is_financial", true).not("cpf", "is", null).order("id").limit(1),
    supabase.from("clinics").select("cnpj").eq("id", DEV_CLINIC_ID).single(),
    supabase.from("nfse_docs").select("id, numero_dps, status, updated_at").eq("invoice_id", faturaId).eq("ambiente", AMBIENTE).maybeSingle(),
  ]);
  if (notaR.error) return falha("As notas ainda não estão ativadas no banco de dados.");
  const responsavel = responsaveisR.data?.[0];
  if (!responsavel?.cpf) return falha("Falta o CPF do responsável financeiro.", contrato.patient_id);
  if (!clinicaR.data?.cnpj) return falha("Falta o CNPJ no cadastro da clínica.");

  let nota = notaR.data;
  if (nota?.status === "autorizada") return { success: true };
  if (nota?.status === "enviando" && Date.now() - Date.parse(nota.updated_at) < 90_000) return falha("Esta nota já está sendo enviada. Aguarde um minuto.");
  if (!nota) {
    const criada = await supabase.from("nfse_docs").insert({ clinic_id: DEV_CLINIC_ID, invoice_id: faturaId, ambiente: AMBIENTE })
      .select("id, numero_dps, status, updated_at").single();
    if (criada.error) return falha("Não foi possível abrir a nota. Tente de novo.");
    nota = criada.data;
  }
  const atualizar = (campos: Record<string, unknown>) =>
    supabase.from("nfse_docs").update({ ...campos, updated_at: new Date().toISOString() }).eq("id", nota.id);
  await atualizar({ status: "enviando", erro: null });

  let resposta: Resposta;
  try {
    const { pfx, senha } = decifrar(config.certificado_cifrado, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const credencial = abrirCertificado(pfx, senha);
    const [ano, mes] = (fatura.due_date as string).split("-");
    const { xml, id } = montarDps({
      emitidaEm: new Date(Date.now() - 60_000), // a Receita recusa hora à frente do relógio dela (E0008)
      competencia: new Date(fatura.paid_at ?? Date.now()),
      numero: Number(nota.numero_dps),
      cnpjPrestador: clinicaR.data.cnpj,
      tomador: { cpf: responsavel.cpf, nome: responsavel.full_name },
      municipio: config.municipio_ibge,
      serie: config.serie,
      codigoServico: config.codigo_servico,
      codigoMunicipal: servico?.codigo_municipal,
      codigoNbs: servico?.codigo_nbs,
      opcaoSimples: config.opcao_simples,
      aliquotaSimples,
      descricao: servico?.descricao_servico || descricaoDoServico({ competencia: `${mes}/${ano}`, paciente: contrato.patients.full_name }),
      valor: Number(fatura.amount),
    });
    resposta = await transmitir(assinarDps(xml, id, credencial), id, credencial);
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    await atualizar({ status: "rejeitada", erro: motivo });
    return falha(`A nota não foi enviada: ${motivo}`);
  }

  const gravada = await atualizar(
    resposta.autorizada
      ? { status: "autorizada", chave_acesso: resposta.chave, nfse_numero: resposta.numero, xml: resposta.xml }
      : { status: "rejeitada", erro: resposta.erro },
  );
  if (!resposta.autorizada) return falha(`Nota recusada: ${resposta.erro}`);
  // Se a gravação falhar, reenviar recupera a mesma nota (mesmo número de DPS).
  if (gravada.error) return falha("A nota saiu, mas não foi salva. Clique de novo para recuperar.");
  return { success: true };
}
