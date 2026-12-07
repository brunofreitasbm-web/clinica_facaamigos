import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { GameActivity } from "@/components/jogos/game-activity";
import { createClient } from "@/lib/supabase/server";
import { logRecordAccess } from "@/lib/record-access-log";
import { buildGameSeries } from "@/lib/jogos/pure";

export const dynamic = "force-dynamic";

export default async function PatientJogosPage({ params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS de patients já garante que só quem tem acesso ao paciente chega aqui;
  // a de game_activity_records repete a regra do Playground.
  const { data: patient } = await supabase.from("patients").select("id, full_name").eq("id", patientId).maybeSingle();
  if (!patient) notFound();

  await logRecordAccess(supabase, patientId, "atividade_jogos");

  const { data } = await supabase
    .from("game_activity_records")
    .select("id, game_key, game_name_snapshot, level, played_at, score, duration_s, plays")
    .eq("patient_id", patientId)
    .order("played_at", { ascending: false })
    .limit(500);
  const records = data ?? [];

  return (
    <main className="flex flex-1 flex-col">
      <PageHeader
        axisLabel="Terapeuta"
        title={`Jogos — ${patient.full_name}`}
        description="Atividade complementar. Não é avaliação."
        descriptionVisible
      />
      <div className="p-6 sm:p-10">
        <GameActivity records={records} series={buildGameSeries(records)} />
      </div>
    </main>
  );
}
