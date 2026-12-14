import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { MensalidadeForm } from "./mensalidade-form";

export const dynamic = "force-dynamic";

export default async function MensalidadeParticularPage() {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) redirect("/");

  const { data } = await createAdminClient()
    .from("particular_billing_config")
    .select("invoice_day, desconto_pct, desconto_ate_dia")
    .eq("clinic_id", DEV_CLINIC_ID)
    .maybeSingle();

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <PageHeader
        hideTitle
        title="Mensalidade particular"
        description="Vencimento e desconto de pontualidade do pacote particular. A supervisão pode abrir exceção em cada contrato."
      />
      <PageContainer>
        <MensalidadeForm config={data} />
      </PageContainer>
    </div>
  );
}
