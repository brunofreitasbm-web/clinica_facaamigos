import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AnamnesePanel } from "@/components/anamnese-panel";
import { canConductFirstAssessment } from "@/lib/anamnese-access";
import { logRecordAccess } from "@/lib/record-access-log";
import { CompleteEvaluationsButton } from "@/app/terapeuta/complete-evaluations-button";

export const dynamic = "force-dynamic";

/**
 * 1ª avaliação (anamnese ampliada) pela porta do terapeuta.
 *
 * A tela já existia em `/supervisao/pacientes/[id]/anamnese`, mas o guard de
 * papel (ROLE_ALLOWED_PREFIXES) devolve qualquer terapeuta para `/terapeuta`
 * antes de a página abrir — na prática só supervisão conseguia registrar a
 * 1ª avaliação, mesmo sendo o terapeuta avaliador quem conduz o atendimento
 * agendado no calendário de 1ª avaliação. Mesma tela, mesma action; o que
 * muda é a rota (dentro de `/terapeuta`) e o link de volta.
 */
export default async function TerapeutaAnamnesePage({ params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: patient } = await supabase.from("patients").select("id, full_name").eq("id", patientId).maybeSingle();
  if (!patient) notFound();

  // Não é avaliador nem foi escalado para a avaliação deste paciente: 404,
  // sem revelar nada sobre o paciente.
  if (!(await canConductFirstAssessment(supabase, user.id, patientId))) notFound();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: completionRow } = await (createAdminClient() as any)
    .from("patients")
    .select("evaluations_completed_at")
    .eq("id", patientId)
    .maybeSingle();

  await logRecordAccess(supabase, patientId, "anamnese");

  return (
    <main className="flex flex-1 flex-col gap-4 pb-10">
      <PageHeader title="1ª Avaliação (Anamnese ampliada)" description={patient.full_name} descriptionVisible />
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-5 sm:px-8">
        <div>
          <Link href={`/terapeuta/paciente/${patientId}`} className="text-[13px] font-semibold no-underline" style={{ color: "var(--color-accent)" }}>
            ← Ficha de {patient.full_name}
          </Link>
        </div>
        <CompleteEvaluationsButton
          patientId={patientId}
          patientName={patient.full_name}
          alreadyCompleted={Boolean((completionRow as { evaluations_completed_at?: string | null } | null)?.evaluations_completed_at)}
          variant="banner"
        />
        <AnamnesePanel
          patientId={patientId}
          returnHref={`/terapeuta/paciente/${patientId}`}
          tcleHref={`/terapeuta/paciente/${patientId}/anamnese/tcle`}
        />
      </div>
    </main>
  );
}
