import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EquipeSubnav } from "@/components/equipe-subnav";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { carregarConfiguracao, clienteDestaques } from "@/lib/destaques/dados";
import { requireStaff } from "@/lib/require-staff";
import { FormConfiguracao } from "./form-configuracao";

export const metadata: Metadata = { title: "Configurar destaques" };
export const dynamic = "force-dynamic";

export default async function ConfiguracoesDestaquesPage() {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) throw new Error(staff.error);
  const cfg = await carregarConfiguracao(await clienteDestaques());
  if (!cfg) redirect("/gestor/destaques");
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <EquipeSubnav activeTab="destaques" />
      <PageHeader title="Configurar destaques" />
      <PageContainer>
        <FormConfiguracao cfg={cfg} />
      </PageContainer>
    </div>
  );
}
