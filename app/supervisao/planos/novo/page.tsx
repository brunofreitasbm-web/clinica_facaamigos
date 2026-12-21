import { isParticularCoverage } from "@/lib/session-duration-pure";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { getSuggestedGoals, getTeamSuggestions } from "@/lib/plan-suggestions";
import { PlanForm, type LockedFamilyAvailability } from "./plan-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { loadClinicCalendar } from "@/lib/clinic-calendar";
import { todayInTimeZone } from "@/lib/timezone";
import { addCalendarDays } from "@/lib/period";

export const dynamic = "force-dynamic";

export default async function NovoPlanoPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string }>;
}) {
  const { paciente } = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Supervisor/gestor: fluxo normal. Terapeuta só entra com a flag
  // `can_create_pts` (cadastro do colaborador) e volta para /terapeuta.
  let isTherapistMode = false;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, can_create_pts")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role === "terapeuta" && profile.can_create_pts) {
      isTherapistMode = true;
    } else if (profile?.role && profile.role !== "supervisor" && profile.role !== "gestor") {
      redirect(profile.role === "terapeuta" ? "/terapeuta" : "/supervisao");
    }
  }

  const clinic = await getClinicIdentity(supabase, DEV_CLINIC_ID);

  // PTS só pode ser iniciado após a 1ª avaliação/anamnese/acolhimento
  // concluída (patients.evaluated_at preenchido) — ver createTreatmentPlan.
  const { data: patients } = await supabase
    .from("patients")
    .select("id, full_name, patient_insurance(is_private, insurer_id)")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["ativo", "avaliacao"])
    .not("evaluated_at", "is", null)
    .order("full_name");

  // Terapeutas da clínica — usado para seleção por clique (não texto livre)
  // do terapeuta direcionado/responsável na grade e no ajuste manual do PTS.
  const { data: therapists } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("role", "terapeuta")
    .eq("hidden_in_app", false)
    .eq("active", true)
    .order("full_name");

  // Salas reais da clínica — usadas pelo "Calendário Conciliado" pra alocar
  // sala de verdade em vez de um nome fictício.
  const { data: rooms } = await supabase
    .from("rooms")
    .select("id, name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .order("name");

  // Disponibilidade real dos terapeutas (app/supervisao/disponibilidade) —
  // o calendário do PTS só sugere/persiste sessão dentro dessa janela; o
  // bloqueio definitivo é o trigger appointments_availability_guard.
  const { data: availability } = await supabase
    .from("professional_availability")
    .select("profile_id, day_of_week, start_time, end_time")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("active", true);

  // Fechamentos cadastrados (feriado municipal, recesso...) pelos próximos ~2
  // anos — o calendário de 6 meses do PTS pula esses dias; feriados nacionais
  // vêm de lib/clinic-calendar-pure. O bloqueio definitivo é o trigger
  // appointments_clinic_hours_guard.
  const todayIso = todayInTimeZone(CLINIC_TIMEZONE);
  const { closures } = await loadClinicCalendar(supabase, todayIso, addCalendarDays(todayIso, 730));

  // Prioridades da família (Módulo 3 MAAIS, slide 22) — pré-preenche o campo
  // do plano com o que a 1ª avaliação (anamnese) já registrou, pra não
  // depender de alguém lembrar de reler a anamnese na hora de montar o PTS.
  let familyPriorities: string | null = null;
  let suggestedGoals: Awaited<ReturnType<typeof getSuggestedGoals>> = [];
  let teamSuggestions: Awaited<ReturnType<typeof getTeamSuggestions>> = [];
  if (paciente) {
    const [{ data: anamnese }, goals, team] = await Promise.all([
      supabase
        .from("anamneses")
        .select("structured")
        .eq("patient_id", paciente)
        .order("conducted_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      getSuggestedGoals(supabase, DEV_CLINIC_ID, paciente),
      getTeamSuggestions(supabase, paciente),
    ]);
    familyPriorities = (anamnese?.structured as Record<string, string | null> | null)?.family_priorities ?? null;
    suggestedGoals = goals;
    teamSuggestions = team;
  }

  // Disponibilidade colhida na devolutiva: só o que continua travado entra no formulário.
  const familyAvailability: Record<string, LockedFamilyAvailability> = {};
  if (user) {
    const admin = createAdminClient();
    const { data: rows } = await admin
      .from("family_availability")
      .select("patient_id, days, shifts, collected_at, collected_by")
      .eq("clinic_id", DEV_CLINIC_ID)
      .is("unlocked_at", null);
    const collectors = [...new Set((rows ?? []).map((r) => r.collected_by))];
    const { data: people } = collectors.length
      ? await admin.from("profiles").select("id, full_name").in("id", collectors)
      : { data: [] as { id: string; full_name: string }[] };
    const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
    for (const r of rows ?? []) {
      familyAvailability[r.patient_id] = {
        days: r.days as LockedFamilyAvailability["days"],
        shifts: r.shifts as LockedFamilyAvailability["shifts"],
        collectedAt: r.collected_at,
        collectedByName: names.get(r.collected_by) ?? "terapeuta avaliador",
      };
    }
  }

  return (
    <main className="flex flex-1 flex-col">
      <PageHeader
        title="Novo plano terapêutico"
        description="Objetivo geral, disciplinas, metas SMART por domínio (com horizonte, estratégia e metodologia) e data de revisão. O plano entra em rascunho e segue para a fila de aprovação."
      />
      <PageContainer>
        <PlanForm
          patients={(patients ?? []).map((p) => ({ id: p.id, full_name: p.full_name, is_particular: isParticularCoverage(p.patient_insurance) }))}
          therapists={therapists ?? []}
          rooms={rooms ?? []}
          availability={availability ?? []}
          closures={closures}
          initialPatientId={paciente ?? ""}
          initialFamilyPriorities={familyPriorities ?? ""}
          suggestedGoals={suggestedGoals}
          teamSuggestions={teamSuggestions}
          clinic={clinic}
          redirectTo={isTherapistMode ? "/terapeuta" : "/supervisao"}
          canGenerateCalendar={!isTherapistMode}
          familyAvailability={familyAvailability}
        />
      </PageContainer>
    </main>
  );
}
