"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { cifrar, dadosDoCertificado } from "@/lib/nfse/config";
import { abrirCertificado } from "@/lib/nfse/dps";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

const falha = (error: string): ActionResult => ({ success: false, error });

export async function salvarNotaFiscal(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return falha(staff.error);

  const texto = (nome: string) => String(formData.get(nome) ?? "").trim();
  const campos = {
    codigo_servico: texto("codigo_servico").replace(/\D/g, ""),
    opcao_simples: texto("opcao_simples"),
    municipio_ibge: texto("municipio_ibge"),
    serie: texto("serie"),
  };
  if (!/^\d{6}$/.test(campos.codigo_servico)) return falha("O código de serviço tem 6 dígitos. Confirme com o contador.");
  if (campos.opcao_simples !== "1" && campos.opcao_simples !== "3") return falha("Escolha o regime tributário.");
  if (!/^\d{7}$/.test(campos.municipio_ibge)) return falha("O código IBGE do município tem 7 dígitos.");
  if (!/^\d{1,5}$/.test(campos.serie)) return falha("A série tem de 1 a 5 números.");

  // Só o Simples usa a alíquota: a Receita recusa a nota de ME/EPP sem ela.
  const aliquota = Number(texto("aliquota_simples").replace("%", "").trim().replace(",", "."));
  const simples = campos.opcao_simples === "3";
  if (simples && !(aliquota > 0 && aliquota < 100)) return falha("Informe a alíquota do Simples em %, por exemplo 6,00. O contador tem esse número.");

  const servico = {
    codigo_municipal: texto("codigo_municipal").replace(/\D/g, "") || null,
    codigo_nbs: texto("codigo_nbs").replace(/\D/g, "") || null,
    descricao_servico: texto("descricao_servico").slice(0, 255) || null,
  };
  if (servico.codigo_municipal && !/^\d{3}$/.test(servico.codigo_municipal)) return falha("O código municipal tem 3 dígitos, por exemplo 001.");
  if (servico.codigo_nbs && !/^\d{9}$/.test(servico.codigo_nbs)) return falha("O código NBS tem 9 dígitos, por exemplo 1.2301.92.00.");

  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const arquivo = formData.get("certificado");
  const senha = String(formData.get("senha") ?? "");
  let certificado = {};

  if (arquivo instanceof File && arquivo.size > 0) {
    if (arquivo.size > 100_000) return falha("Arquivo grande demais para um certificado A1 (.pfx ou .p12).");
    if (!senha) return falha("Informe a senha do certificado.");
    const pfx = Buffer.from(await arquivo.arrayBuffer()).toString("base64");
    let dados: ReturnType<typeof dadosDoCertificado>;
    try {
      dados = dadosDoCertificado(abrirCertificado(pfx, senha).cert);
    } catch {
      return falha("Não foi possível abrir o certificado. Confira a senha e se o arquivo é o A1 (.pfx ou .p12).");
    }
    if (dados.validade < new Date()) return falha("Este certificado está vencido. Envie o novo.");
    const { data: clinica } = await admin.from("clinics").select("cnpj").eq("id", DEV_CLINIC_ID).single();
    // Mesma raiz (8 dígitos): matriz e filial podem usar o mesmo certificado.
    const raiz = String(clinica?.cnpj ?? "").replace(/\D/g, "").slice(0, 8);
    if (raiz && dados.cnpj && !dados.cnpj.startsWith(raiz)) return falha(`Este certificado é de outro CNPJ (${dados.titular}).`);
    certificado = {
      certificado_cifrado: cifrar({ pfx, senha }, process.env.SUPABASE_SERVICE_ROLE_KEY!),
      certificado_titular: dados.titular,
      certificado_validade: dados.validade.toISOString().slice(0, 10),
    };
  }

  const linha = { ...campos, ...certificado, updated_by: staff.userId, updated_at: new Date().toISOString() };
  const atual = await admin.from("nfse_config").select("clinic_id").eq("clinic_id", DEV_CLINIC_ID).maybeSingle();
  if (atual.error) return falha("A configuração ainda não está ativada no banco de dados.");
  if (!atual.data && !("certificado_cifrado" in certificado)) return falha("Envie o certificado A1 e a senha.");
  const { error } = atual.data
    ? await admin.from("nfse_config").update(linha).eq("clinic_id", DEV_CLINIC_ID)
    : await admin.from("nfse_config").insert({ clinic_id: DEV_CLINIC_ID, ...linha });
  if (error) return falha("Não foi possível salvar. Tente de novo.");

  if (simples) {
    const { error: erroAliquota } = await admin.from("nfse_config").update({ aliquota_simples: aliquota }).eq("clinic_id", DEV_CLINIC_ID);
    if (erroAliquota) return falha("Os outros dados foram salvos, mas a alíquota do Simples ainda não está disponível no banco de dados.");
  }

  // Sem as colunas novas no banco, só reclama se havia algo para gravar.
  const { error: erroServico } = await admin.from("nfse_config").update(servico).eq("clinic_id", DEV_CLINIC_ID);
  if (erroServico && Object.values(servico).some(Boolean)) return falha("Os outros dados foram salvos, mas código municipal, NBS e descrição ainda não estão disponíveis no banco de dados.");

  // Ligar/desligar a emissão automática. Se a coluna ainda não existe no banco, desligar passa e ligar avisa.
  const automatico = formData.get("emitir_automatico") === "on";
  const { error: erroAuto } = await admin.from("nfse_config").update({ emitir_automatico: automatico }).eq("clinic_id", DEV_CLINIC_ID);
  if (erroAuto && automatico) return falha("Os dados foram salvos, mas a emissão automática ainda não está disponível no banco de dados.");

  revalidatePath("/gestor/configuracoes/nota-fiscal");
  return { success: true };
}
