import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { logRecordAccess } from "@/lib/record-access-log";
import { getPlaygroundDetail } from "@/lib/playground/detail";
import { PlaygroundAssessmentDetail } from "@/components/playground/assessment-detail";

export const dynamic = "force-dynamic";

export default async function PatientPlaygroundPage({ params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS de patients garante que só quem tem acesso ao paciente chega aqui. A
  // exceção é a aba "Avaliação playground" do Prontuário (supervisão, gestão e
  // terapeuta avaliador): quem passa nesse guard abre a ficha de qualquer criança.
  let reader: Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient> = supabase;
  let { data: patient } = await supabase.from("patients").select("id, full_name").eq("id", patientId).maybeSingle();
  if (!patient && (await canViewPlaygroundAssessments(supabase, user.id))) {
    reader = createAdminClient();
    ({ data: patient } = await reader.from("patients").select("id, full_name").eq("id", patientId).maybeSingle());
  }
  if (!patient) notFound();

  await logRecordAccess(supabase, patientId, "avaliacao_protocolo");

  const series = await getPlaygroundDetail(reader, patientId);

  return (
    <main className="flex flex-1 flex-col">
      <PageHeader
        axisLabel="Terapeuta"
        title={`Avaliação do playground — ${patient.full_name}`}
        description="VB-MAPP preenchido pelos terapeutas do playground ao longo das visitas, com autor e especialidade de cada item."
      />
      <div className="p-6 sm:p-10">
        <PlaygroundAssessmentDetail series={series} />
      </div>
    </main>
  );
}
