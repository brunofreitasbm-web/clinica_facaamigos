import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { AMBIENTE } from "@/lib/nfse/dps";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { NotaFiscalForm } from "./nota-fiscal-form";

export const dynamic = "force-dynamic";

export default async function NotaFiscalPage() {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) redirect("/");

  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  // O certificado cifrado não é selecionado: nada dele vai para o navegador.
  const { data } = await admin
    .from("nfse_config")
    .select("codigo_servico, opcao_simples, municipio_ibge, serie, certificado_titular, certificado_validade")
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();

  // Em consultas separadas: sem a coluna nova no banco, o resto da tela continua funcionando.
  const [{ data: auto }, { data: tributos }, { data: servico }] = await Promise.all([
    admin.from("nfse_config").select("emitir_automatico").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
    admin.from("nfse_config").select("aliquota_simples").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
    admin.from("nfse_config").select("codigo_municipal, codigo_nbs, descricao_servico").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
  ]);

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <PageHeader
        hideTitle
        title="Nota Fiscal"
        description={`Dados usados para emitir a NFS-e.${AMBIENTE === "PRODUCAO" ? "" : " Ambiente de teste: as notas não têm valor fiscal."}`}
      />
      <PageContainer>
        <NotaFiscalForm config={data ? { ...data, emitir_automatico: !!auto?.emitir_automatico, aliquota_simples: tributos?.aliquota_simples ?? null, codigo_municipal: servico?.codigo_municipal ?? null, codigo_nbs: servico?.codigo_nbs ?? null, descricao_servico: servico?.descricao_servico ?? null } : null} />
      </PageContainer>
    </div>
  );
}
