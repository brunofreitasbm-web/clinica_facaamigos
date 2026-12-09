"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { zonedDateTimeToUtc } from "@/lib/timezone";
import { getActiveAuthorizationId } from "@/lib/active-authorization";
import type { ActionResult } from "@/lib/action-result";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRowFitsAvailability } from "@/lib/devolutiva-availability-pure";

type GeneratedSessionInput = {
  date?: string;
  timeSlot?: string;
  disciplineLabel?: string;
  therapistId?: string | null;
  roomId?: string | null;
  conflictStatus?: string;
};

type ProgramInput = {
  name?: string;
  targetType?: string;
  masteryCriterion?: string | null;
  protocolItemId?: string | null;
};

type GoalInput = {
  discipline?: string;
  domain?: string;
  description?: string;
  baseline?: string;
  target?: string;
  criterion?: string;
  horizon?: string;
  strategy?: string;
  methodology?: string;
  programs?: ProgramInput[];
};

const PROGRAM_TARGET_TYPES = ["tentativa", "duracao", "frequencia", "tarefa"] as const;

type DisciplineMixInput = Record<string, { sessoesSemana?: number; dias?: string[]; turno?: string }>;

export async function createTreatmentPlan(
  patientId: string,
  formData: FormData,
): Promise<ActionResult> {
  if (!patientId) {
    return { success: false, error: "Selecione um paciente." };
  }

  const reviewDueAt = String(formData.get("review_due_at") ?? "").trim();
  const generalObjective = String(formData.get("general_objective") ?? "").trim();
  const familyPriorities = String(formData.get("family_priorities") ?? "").trim();

  let disciplineMix: DisciplineMixInput;
  let goalsInput: GoalInput[];
  let generatedSessionsInput: GeneratedSessionInput[];
  try {
    disciplineMix = JSON.parse(String(formData.get("discipline_mix") ?? "{}"));
    goalsInput = JSON.parse(String(formData.get("goals") ?? "[]"));
    generatedSessionsInput = JSON.parse(String(formData.get("pts_generated_sessions") ?? "[]"));
  } catch {
    return { success: false, error: "Dados do formulário inválidos. Recarregue a página e tente de novo." };
  }

  const disciplineEntries = Object.entries(disciplineMix);
  if (disciplineEntries.length === 0) {
    return { success: false, error: "Selecione ao menos uma disciplina do plano." };
  }
  if (disciplineEntries.some(([, v]) => !v || !Number.isInteger(v.sessoesSemana) || v.sessoesSemana! < 1)) {
    return { success: false, error: "Cada disciplina selecionada precisa de sessões/semana (número inteiro, mínimo 1)." };
  }

  const goals = goalsInput
    .map((g) => ({
      discipline: (g.discipline ?? "").trim(),
      domain: (g.domain ?? "").trim(),
      description: (g.description ?? "").trim(),
      baseline: (g.baseline ?? "").trim() || null,
      target: (g.target ?? "").trim() || null,
      criterion: (g.criterion ?? "").trim() || null,
      horizon: (g.horizon ?? "").trim() || null,
      strategy: (g.strategy ?? "").trim() || null,
      methodology: (g.methodology ?? "").trim() || null,
      // Programas ABA (coleta por tentativa, tabela `programs`) anexados a
      // esta meta — só relevante pra discipline='aba'. Ver
      // lib/plan-suggestions.ts e o CHECK de `programs` (exatamente um entre
      // domain_taxonomy_id/protocol_item_id).
      programs: (g.programs ?? [])
        .map((p) => ({
          name: (p.name ?? "").trim(),
          targetType: PROGRAM_TARGET_TYPES.includes(p.targetType as (typeof PROGRAM_TARGET_TYPES)[number])
            ? (p.targetType as (typeof PROGRAM_TARGET_TYPES)[number])
            : "tentativa",
          masteryCriterion: (p.masteryCriterion ?? "").trim() || null,
          protocolItemId: p.protocolItemId ?? null,
        }))
        .filter((p) => p.name),
    }))
    .filter((g) => g.discipline || g.domain || g.description);

  if (goals.length === 0) {
    return { success: false, error: "Adicione ao menos uma meta." };
  }
  if (goals.some((g) => !g.discipline || !g.domain || !g.description)) {
    return { success: false, error: "Toda meta precisa de disciplina, domínio e descrição." };
  }

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let isTherapistWithPtsAccess = false;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, can_create_pts")
      .eq("id", user.id)
      .maybeSingle();

    const isStaffRole = profile?.role === "supervisor" || profile?.role === "gestor";
    isTherapistWithPtsAccess = profile?.role === "terapeuta" && profile.can_create_pts === true;

    if (profile?.role && !isStaffRole && !isTherapistWithPtsAccess) {
      return {
        success: false,
        error: "Apenas Supervisor, Gestor ou terapeuta com acesso ao PTS podem criar um Plano Terapêutico Singular (PTS).",
      };
    }
  }

  const { data: patient, error: patientLookupError } = await supabase
    .from("patients")
    .select("id, clinic_id, evaluated_at")
    .eq("id", patientId)
    .maybeSingle();

  if (patientLookupError || !patient) {
    return { success: false, error: "Paciente não encontrado." };
  }

  if (!patient.evaluated_at) {
    return {
      success: false,
      error: "O PTS só pode ser iniciado após a conclusão da 1ª avaliação/anamnese/acolhimento do paciente.",
    };
  }

  // Disponibilidade colhida na devolutiva (travada): dias e turno do plano têm
  // que caber nela. Lê com o client admin porque a RLS da tabela é só da supervisão.
  const { data: lockedAvailability } = await createAdminClient()
    .from("family_availability")
    .select("days, shifts")
    .eq("patient_id", patientId)
    .is("unlocked_at", null)
    .maybeSingle();
  if (lockedAvailability) {
    for (const [, row] of disciplineEntries) {
      const problem = checkRowFitsAvailability(row, { days: lockedAvailability.days as never, shifts: lockedAvailability.shifts as never });
      if (problem) return { success: false, error: problem };
    }
  }

  // version é sequencial por paciente (não o default de coluna, que é
  // sempre 1) — precisa buscar o maior version já existente e somar 1.
  // Também usado como previous_plan_id — dá pra seguir o histórico entre
  // versões, que antes só existia como um contador solto (PTS, slide 34:
  // "o PDI não termina quando é entregue").
  const { data: lastPlan } = await supabase
    .from("treatment_plans")
    .select("id, version, status, discipline_mix, previous_plan_id")
    .eq("patient_id", patientId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (lastPlan?.version ?? 0) + 1;

  // Rascunho vazio criado pela devolutiva (sem disciplinas): é completado aqui,
  // em vez de abrir uma segunda versão ao lado dele.
  const emptyDraft =
    lastPlan?.status === "rascunho" && Object.keys((lastPlan.discipline_mix as Record<string, unknown> | null) ?? {}).length === 0
      ? lastPlan
      : null;

  const planFields = {
    discipline_mix: disciplineMix,
    review_due_at: reviewDueAt || null,
    general_objective: generalObjective || null,
    family_priorities: familyPriorities || null,
  };
  const { data: plan, error: planError } = emptyDraft
    ? await supabase.from("treatment_plans").update(planFields).eq("id", emptyDraft.id).select("id").single()
    : await supabase
        .from("treatment_plans")
        .insert({ ...planFields, patient_id: patientId, version: nextVersion, previous_plan_id: lastPlan?.id ?? null })
        .select("id")
        .single();

  if (planError || !plan) {
    return { success: false, error: "Não foi possível criar o plano terapêutico. Verifique se você tem permissão para este paciente e tente de novo." };
  }

  // Insere meta a meta (em vez de bulk insert) porque cada meta de ABA com
  // programas anexados precisa do id da meta recém-criada de volta pra
  // gravar em `programs.plan_goal_id` — a ordem de retorno de um insert em
  // lote não é garantida pelo Postgres.
  const domainTaxonomyCache = new Map<string, string>();

  async function resolveDomainTaxonomyId(clinicId: string, discipline: string, domain: string): Promise<string | null> {
    const cacheKey = `${discipline}::${domain}`;
    const cached = domainTaxonomyCache.get(cacheKey);
    if (cached) return cached;

    const { data: existing } = await supabase
      .from("domain_taxonomy")
      .select("id")
      .eq("clinic_id", clinicId)
      .eq("discipline", discipline)
      .eq("domain", domain)
      .maybeSingle();

    if (existing) {
      domainTaxonomyCache.set(cacheKey, existing.id);
      return existing.id;
    }

    const { data: created, error } = await supabase
      .from("domain_taxonomy")
      .insert({ clinic_id: clinicId, discipline, domain })
      .select("id")
      .single();

    if (error || !created) return null;
    domainTaxonomyCache.set(cacheKey, created.id);
    return created.id;
  }

  let programsFailed = false;

  for (const g of goals) {
    const { data: createdGoal, error: goalError } = await supabase
      .from("plan_goals")
      .insert({
        treatment_plan_id: plan.id,
        discipline: g.discipline,
        domain: g.domain,
        description: g.description,
        baseline: g.baseline,
        target: g.target,
        criterion: g.criterion,
        horizon: g.horizon,
        strategy: g.strategy,
        methodology: g.methodology,
      })
      .select("id")
      .single();

    if (goalError || !createdGoal) {
      return {
        success: false,
        error:
          "O plano foi criado em rascunho, mas houve erro ao salvar as metas. Abra o plano depois para completar as metas manualmente.",
      };
    }

    for (const p of g.programs) {
      let domainTaxonomyId: string | null = null;
      if (!p.protocolItemId) {
        domainTaxonomyId = await resolveDomainTaxonomyId(patient.clinic_id, g.discipline, g.domain);
        if (!domainTaxonomyId) {
          programsFailed = true;
          continue;
        }
      }

      const { error: programError } = await supabase.from("programs").insert({
        plan_goal_id: createdGoal.id,
        protocol_item_id: p.protocolItemId,
        domain_taxonomy_id: p.protocolItemId ? null : domainTaxonomyId,
        name: p.name,
        target_type: p.targetType,
        mastery_criterion: p.masteryCriterion,
      });

      if (programError) programsFailed = true;
    }
  }

  // Persiste o "Calendário de Sessões Conciliado" como appointments reais.
  // `pts_generated_sessions` vem serializado pelo client (plan-form.tsx).
  // Linhas sem terapeuta/sala reais
  // (conflictStatus MANUAL_REQUIRED, ou therapistId/roomId nulos) ficam de
  // fora — o supervisor ajusta manualmente na agenda depois.
  //
  // Insere uma sessão por vez (não em lote) pra capturar erro individual
  // (sobreposição — 23P01 — ou terapeuta fora da janela de disponibilidade,
  // ver appointments_availability_guard) sem abortar as demais sessões do
  // calendário, mesmo racional do loop de plan_goals acima.
  type ValidGeneratedSession = { date: string; timeSlot: string; therapistId: string; roomId: string; disciplineLabel?: string };
  // Terapeuta com acesso ao PTS não grava agenda (RLS de appointments é de
  // recepção/supervisor/gestor): o calendário fica para a supervisão.
  const validSessions: ValidGeneratedSession[] = (isTherapistWithPtsAccess ? [] : generatedSessionsInput)
    .filter((s) => Boolean(s.date && s.timeSlot && s.therapistId && s.roomId && s.conflictStatus !== "MANUAL_REQUIRED"))
    .map((s) => ({
      date: s.date as string,
      timeSlot: s.timeSlot as string,
      therapistId: s.therapistId as string,
      roomId: s.roomId as string,
      disciplineLabel: s.disciplineLabel,
    }));

  const patientClinicId = patient.clinic_id;
  const appointmentTypeCache = new Map<string, { id: string } | null>();
  async function resolveAppointmentType(disciplineLabel: string) {
    if (appointmentTypeCache.has(disciplineLabel)) return appointmentTypeCache.get(disciplineLabel) ?? null;
    const { data } = await supabase
      .from("appointment_types")
      .select("id, name")
      .eq("clinic_id", patientClinicId)
      .ilike("name", disciplineLabel)
      .maybeSingle();
    appointmentTypeCache.set(disciplineLabel, data ?? null);
    return data ?? null;
  }

  let sessionsSkipped = isTherapistWithPtsAccess ? 0 : generatedSessionsInput.length - validSessions.length;
  let sessionsFailed = 0;

  for (const s of validSessions) {
    const [startTime, endTime] = s.timeSlot.split(" - ").map((t) => t.trim());
    if (!startTime || !endTime) {
      sessionsSkipped++;
      continue;
    }

    const disciplineLabel = s.disciplineLabel || "";
    const appointmentType = disciplineLabel ? await resolveAppointmentType(disciplineLabel) : null;
    const authorizationId = await getActiveAuthorizationId(supabase, patientId, disciplineLabel || null);

    const startsAt = zonedDateTimeToUtc(s.date, startTime, CLINIC_TIMEZONE);
    const endsAt = zonedDateTimeToUtc(s.date, endTime, CLINIC_TIMEZONE);

    const { error: appointmentError } = await supabase.from("appointments").insert({
      patient_id: patientId,
      therapist_id: s.therapistId,
      room_id: s.roomId,
      discipline: disciplineLabel || "outra",
      appointment_type_id: appointmentType?.id ?? null,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: "agendada",
      authorization_id: authorizationId,
      is_provisional: !authorizationId,
    });

    if (appointmentError) sessionsFailed++;
  }

  revalidatePath("/supervisao");
  revalidatePath("/terapeuta");
  revalidatePath("/recepcao/agenda");

  if (programsFailed) {
    return {
      success: false,
      error:
        "O plano e as metas foram salvos, mas houve erro ao salvar um ou mais programas ABA. Abra o plano depois para revisar a coleta de dados dessa meta.",
    };
  }

  const sessionsNotScheduled = sessionsSkipped + sessionsFailed;
  if (sessionsNotScheduled > 0) {
    return {
      success: false,
      error: `Plano e metas salvos. ${sessionsNotScheduled} sessão(ões) do calendário conciliado não puderam ser agendadas automaticamente (terapeuta/sala pendente de ajuste manual, ou conflito de horário) — ajuste manualmente na agenda.`,
    };
  }

  return { success: true };
}
