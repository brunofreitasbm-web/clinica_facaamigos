// Gera o PDF do Contrato de Prestação de Serviços (paciente particular) com o
// timbre da clínica. GET para abrir num <a target="_blank"> (mesmo padrão de /api/arquivos/*).
import type { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { getAdmin, inlineHeaders, messagePage, notFoundPage } from "@/lib/file-access-server";
import { requireStaff } from "@/lib/require-staff";
import { isUuid } from "@/lib/uuid";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { loadParticularPlanCatalog } from "@/lib/particular-plans";
import { ServiceContractDocument } from "@/lib/service-contract-pdf";
import { enderecoBr, type ContractInput } from "@/lib/service-contract-pure";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ contractId: string }> }) {
  const { contractId } = await ctx.params;
  if (!isUuid(contractId)) return notFoundPage();
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return messagePage(403, staff.error);
  const admin = getAdmin();
  if ("status" in admin) return admin;

  const { data: c } = await admin
    .from("patient_contracts")
    .select("monthly_fee, payment_day, start_date, sessions_per_month, plan_type, patient_id, patients(full_name, cpf, address_logradouro, address_numero, address_complemento, address_bairro, address_cidade, address_uf, address_cep)")
    .eq("id", contractId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!c) return notFoundPage();
  const patient = Array.isArray(c.patients) ? c.patients[0] : c.patients;
  if (!patient) return notFoundPage();

  const [clinic, plans, { data: guardians }] = await Promise.all([
    getClinicIdentity(admin, DEV_CLINIC_ID),
    loadParticularPlanCatalog(admin, true),
    admin.from("guardians").select("full_name, cpf, rg, relationship, is_financial, email, phone").eq("patient_id", c.patient_id),
  ]);
  const g = [...(guardians ?? [])].sort((a, b) => Number(b.is_financial) - Number(a.is_financial))[0];
  const fee = Number(c.monthly_fee);
  const sessoes = c.sessions_per_month ?? 0;
  // O contrato não guarda o código do pacote: valor + sessões identificam o plano.
  const plan = plans.find((p) => p.price === fee && p.sessions === sessoes);

  const data: ContractInput = {
    clinic: { nome: clinic.nomeFantasia, razaoSocial: clinic.razaoSocial, cnpj: clinic.cnpj, endereco: clinic.endereco, cidade: clinic.cidade },
    patient: { nome: patient.full_name, cpf: patient.cpf },
    payer: g
      ? {
          nome: g.full_name,
          cpf: g.cpf,
          rg: g.rg,
          relacao: g.relationship,
          email: g.email,
          telefone: g.phone,
          // O endereço é o da família, guardado no cadastro do paciente.
          endereco:
            enderecoBr({ logradouro: patient.address_logradouro, numero: patient.address_numero, complemento: patient.address_complemento, bairro: patient.address_bairro, cidade: patient.address_cidade, uf: patient.address_uf, cep: patient.address_cep }) || null,
        }
      : null,
    servico: {
      nome: plan?.name ?? "Plano particular",
      oneOff: plan?.oneOff ?? false,
      sessoes,
      valor: fee,
      diaVencimento: c.payment_day,
      inicio: c.start_date,
    },
  };

  const pdf = await renderToBuffer(createElement(ServiceContractDocument, { clinic, data }) as Parameters<typeof renderToBuffer>[0]);
  return new Response(new Uint8Array(pdf), { headers: inlineHeaders("application/pdf", "contrato-prestacao-servicos.pdf", pdf.length) });
}
