import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { ParticularesTabs } from "../particulares-tabs";
import { CobrancaForm } from "./cobranca-form";

export const dynamic = "force-dynamic";

export default async function CobrancaPage() {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) redirect("/supervisao");

  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  // A chave cifrada não é selecionada: nada dela vai para o navegador.
  const { data } = await admin.from("asaas_config").select("ambiente, multa_pct, juros_mes_pct, conta_nome, aceite_recorrente_ativo").eq("clinic_id", DEV_CLINIC_ID).maybeSingle();

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <PageHeader hideTitle title="Particular" />
        <ParticularesTabs active="cobranca" />
        <CobrancaForm config={data ? { ambiente: data.ambiente, multa: Number(data.multa_pct), juros: Number(data.juros_mes_pct), conta: data.conta_nome, aceite: !!data.aceite_recorrente_ativo } : null} />
      </PageContainer>
    </main>
  );
}
