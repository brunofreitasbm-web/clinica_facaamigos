import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { EmergencyForm } from "./emergency-form";
import { PageContainer } from "@/components/page-container";

export const dynamic = "force-dynamic";

export default async function EmergenciasPage() {
  const supabase = await createClient();

  const { data: therapists } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("role", "terapeuta")
    .eq("hidden_in_app", false)
    .eq("active", true)
    .order("full_name");

  return (
    <PageContainer>
      <PageHeader title="Aviso em Massa — Ausência de Terapeuta" hideTitle />

      <EmergencyForm therapists={(therapists ?? []).map((t) => ({ id: t.id, name: t.full_name }))} />
    </PageContainer>
  );
}
