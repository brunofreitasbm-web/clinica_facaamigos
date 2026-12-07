import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { logRecordAccess } from "@/lib/record-access-log";
import { getPlaygroundDetail } from "@/lib/playground/detail";
import { PlaygroundAssessmentDetail } from "@/components/playground/assessment-detail";
import { PageContainer } from "@/components/page-container";

export const dynamic = "force-dynamic";

export default async function SupervisaoPlaygroundPatientPage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  const { patientId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await canViewPlaygroundAssessments(supabase, user.id))) redirect("/supervisao/playground");

  const admin = createAdminClient();
  const { data: patient } = await admin.from("patients").select("id, full_name").eq("id", patientId).maybeSingle();
  if (!patient) notFound();

  await logRecordAccess(supabase, patientId, "avaliacao_protocolo");

  const series = await getPlaygroundDetail(admin, patientId);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-1">
              Playground · Avaliação paralela
            </h6>
            <h1 className="m-0">Avaliação do playground — {patient.full_name}</h1>
            <p className="mt-1 text-sm text-ink-faint">
              VB-MAPP preenchido pelos terapeutas do playground ao longo das visitas, com autor e especialidade de cada item.
            </p>
          </div>
          <Link href="/supervisao/playground" className="btn btn-secondary flex items-center gap-1.5">
            <ArrowLeft size={16} aria-hidden /> Voltar ao Playground
          </Link>
        </div>

        <PlaygroundAssessmentDetail series={series} />
      </PageContainer>
    </main>
  );
}
