import Link from "next/link";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { PatientTabs, type FrequencyDay, type GoalRow, type EvolutionNote, type BillingRow } from "@/components/prontuario/patient-tabs";
import { PatientIdentityBar } from "@/components/patient-identity-bar";
import { StageChecklist } from "@/components/stage-checklist";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { getPatientJourney } from "@/lib/patient-journey";
import { getPatientIdentitySummary } from "@/lib/patient-identity";
import { APPOINTMENT_STATUS_STYLE, AUTHORIZATION_STATUS_STYLE } from "@/lib/appointment-status-style";
import { getFeedPosts } from "@/lib/feed-posts";
import { getPatientAbaLearningCurves } from "@/lib/patient-metrics";
import { logRecordAccess } from "@/lib/record-access-log";
import { fmtDate as fmtDateShared, fmtDateTime } from "@/lib/format";
import { getBehaviorCatalog } from "@/lib/behavior-catalog";
import { getMetasTrabalhadas, type SessionNoteStructured } from "@/lib/session-note-fields";
import { StageActionForm } from "./stage-action-form";
import { EditRegistrationButton } from "./edit-registration-button";
import { DocumentsTable } from "@/components/prontuario/documents-table";
import { DOCUMENT_ROW_COLUMNS, mapDocumentRows } from "@/lib/patient-dossier";
import { DocumentUploadForm } from "@/components/prontuario/document-upload-form";
import { FeedPostForm } from "./feed-post-form";
import { AbsenceReportsList, type PendingAbsenceReport } from "./absence-reports-list";
import { GuideStep } from "./guide-step";
import { PlanRequestStep } from "./plan-request-step";
import { parseAuthorizedGuide, suggestedGuideFromExtraction } from "@/lib/reception-queue/draft-guide";
import { getSingleRegistrationDraft } from "@/lib/reception-queue/single-draft";
import { draftToFilaSource } from "@/lib/fila/fila-source";
import { buildFilaItem } from "@/lib/fila/fila-model-pure";
import { toFilaDetail } from "@/lib/fila/fila-detail-pure";
import { NewAuthorizationToggle } from "./new-authorization-toggle";
import { checkHasPendingPtsNotice } from "@/components/prontuario/notify-pts-actions";
import {
  scheduleEvaluation,
  markEvaluationDone,
  activatePatient,
  markPatientActiveDirectly,
  setEmergencyContact,
} from "./stage-actions";
import { PageContainer } from "@/components/page-container";

// Papéis que a RLS de `documents` permite escrever (clínica inteira, ou
// terapeuta vinculado ao paciente). Mostrar o formulário pra esses papéis é
// só conveniência de UI — a RLS já é o portão real do INSERT, então um
// terapeuta sem vínculo com este paciente veria o formulário mas o envio
// falharia com a mensagem de permissão da Server Action.
const CAN_UPLOAD_ROLES = ["gestor", "supervisor", "recepcao", "terapeuta"];

const fmtDate = (iso: string | null | undefined) => fmtDateShared(iso, CLINIC_TIMEZONE);

export const dynamic = "force-dynamic";

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function getPlanWithGoals(supabase: Supabase, patientId: string) {
  const { data: treatmentPlan } = await supabase
    .from("treatment_plans")
    .select("id, status, approved_at, version")
    .eq("patient_id", patientId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: goals } = treatmentPlan
    ? await supabase
        .from("plan_goals")
        .select("id, description, domain, criterion, status")
        .eq("treatment_plan_id", treatmentPlan.id)
    : { data: [] };
  return { treatmentPlan, goals };
}

async function getNotesWithGoalNames(supabase: Supabase, patientId: string) {
  const { data: notesRaw } = await supabase
    .from("session_notes")
    .select(
      "id, version, structured, free_text, created_at_server, appointment_id, appointments!inner(patient_id, starts_at), profiles!session_notes_therapist_id_fkey(full_name)",
    )
    .eq("appointments.patient_id", patientId)
    .order("created_at_server", { ascending: false })
    .limit(10);
  const allMetaGoalIds = Array.from(
    new Set(
      (notesRaw ?? []).flatMap((n) => getMetasTrabalhadas(n.structured as SessionNoteStructured | null).map((m) => m.plan_goal_id)),
    ),
  );
  const goalDescriptionById = new Map<string, string>();
  if (allMetaGoalIds.length > 0) {
    const { data: metaGoals } = await supabase.from("plan_goals").select("id, description").in("id", allMetaGoalIds);
    for (const g of metaGoals ?? []) goalDescriptionById.set(g.id, g.description);
  }
  return { notesRaw, goalDescriptionById };
}

export default async function PacientePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [
    { data: patient, error: patientError },
    {
      data: { user },
    },
  ] = await Promise.all([
    supabase
      .from("patients")
      .select(
        "id, full_name, status, birth_date, evaluated_at, first_session_at, entry_source, complaint, cid, support_level, medication, allergies, comorbidities, address_cep, address_logradouro, address_numero, address_complemento, address_bairro, address_cidade, address_uf",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.auth.getUser(),
  ]);

  if (patientError) {
    console.error(`[PacientePage] Erro ao buscar paciente ${id}:`, patientError);
  }

  if (!patient) notFound();

  // Interessado ainda não é paciente: sem prontuário até o plano ser autorizado.
  if (patient.status === "interessado") redirect("/recepcao/pacientes/pendencias");

  // Tudo que só depende do id sai junto; o registro de acesso (LGPD) continua
  // aguardado antes de a ficha ser renderizada.
  const [
    ,
    { data: guardians },
    journey,
    // Header de identificação (PRD §1) — lógica compartilhada com a tela de
    // evolução do terapeuta via lib/patient-identity.ts.
    { insurance: activeInsurance, activeAuthorization },
    { data: therapists },
    { data: rooms },
    { data: insurersRaw },
    // Catálogo de procedimentos por convênio (ex.: PROASA) — vira dropdown no
    // formulário de guia em vez de texto livre, pra `authorizations.procedure_code`
    // sair já compatível com o código que a agenda usa pra achar a guia certa
    // (ver appointment_types.procedure_code em app/recepcao/agenda/actions.ts).
    { data: pricesData },
    // Seção fixa "Guias" (sempre visível, inclusive com o paciente já ativo —
    // diferente do formulário do passo 3 do checklist, que só aparece durante
    // o onboarding). Histórico completo, mais recente primeiro.
    { data: authorizationHistoryRaw },
    // RLS de `documents` decide sozinha o que aparece aqui por papel — nunca
    // filtramos manualmente por role na aplicação (gestor/supervisor/recepção/
    // faturamento veem tudo da clínica; terapeuta só do paciente vinculado;
    // responsável só o que tiver shared_with_family=true).
    { data: documents },
    viewerProfile,
    // Mural da família (PRD §4) — mural independente das evoluções, mesma
    // regra de RLS (feed_posts_read) decide o que aparece; ver lib/feed-posts.ts.
    feedPosts,
    // Faltas informadas pela família ainda aguardando decisão da recepção
    // (PRD §5) — as que já foram auto-aprovadas pelo trigger
    // absence_report_apply (anexo ou categoria 'doenca') não aparecem aqui.
    { data: pendingAbsenceRaw },
    // ── Conteúdo das abas do prontuário.
    { data: recentAppointments },
    { treatmentPlan, goals },
    { data: teamAccess },
    { data: billingItems },
    hasPendingPtsNotice,
    { notesRaw, goalDescriptionById },
    behaviorCatalog,
    abaPrograms,
    { data: journeyDrafts },
    { data: healthPlans },
  ] = await Promise.all([
    logRecordAccess(supabase, id, "prontuario", user?.id),
    supabase
      .from("guardians")
      .select("id, full_name, phone, is_emergency_contact, is_financial")
      .eq("patient_id", id),
    getPatientJourney(supabase, patient),
    getPatientIdentitySummary(supabase, id),
    supabase
      .from("profiles")
      .select("id, full_name, is_evaluator")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true)
      .order("full_name"),
    supabase.from("rooms").select("id, name").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    supabase.from("insurers").select("id, name").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    supabase
      .from("insurer_price_tables")
      .select("insurer_id, procedure_code, procedure_name")
      .order("procedure_code"),
    supabase
      .from("authorizations")
      .select(
        "id, guide_number, procedure_code, sessions_authorized, sessions_used, valid_from, valid_to, status, authorization_password, password_valid_until, patient_insurance!inner(patient_id, insurers(name))",
      )
      .eq("patient_insurance.patient_id", id)
      .order("valid_from", { ascending: false }),
    supabase
      .from("documents")
      .select(DOCUMENT_ROW_COLUMNS)
      .eq("patient_id", id)
      .order("uploaded_at", { ascending: false }),
    user
      ? supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle()
          .then((r) => r.data)
      : null,
    getFeedPosts(supabase, id),
    supabase
      .from("absence_reports")
      .select(
        "id, reason_category, reason_text, attachment_storage_path, appointments!inner(patient_id, starts_at), profiles!reported_by(full_name)",
      )
      .eq("appointments.patient_id", id)
      .eq("status", "em_analise")
      .order("created_at", { ascending: false }),
    supabase
      .from("appointments")
      .select("id, starts_at, status")
      .eq("patient_id", id)
      .not("status", "in", NON_OCCURRED_IN_FILTER)
      .order("starts_at", { ascending: false })
      .limit(20),
    getPlanWithGoals(supabase, id),
    supabase
      .from("patient_access")
      .select("id, profile_id, profiles!profile_id(full_name, council_type)")
      .eq("patient_id", id)
      .eq("access_type", "terapeuta")
      .is("revoked_at", null),
    supabase
      .from("billing_items")
      .select("id, amount, status, appointment_id, appointments!inner(patient_id, starts_at, discipline)")
      .eq("appointments.patient_id", id),
    checkHasPendingPtsNotice(id),
    getNotesWithGoalNames(supabase, id),
    getBehaviorCatalog(supabase, { activeOnly: false }),
    getPatientAbaLearningCurves(supabase, patient.id),
    supabase
      .from("registration_drafts")
      .select("id, extracted, authorized_guide, plan_authorized_at, authorization_id, authorization_waived")
      .eq("patient_id", id)
      .neq("status", "rejected")
      .order("created_at", { ascending: false }),
    supabase.from("patient_insurance").select("insurer_id").eq("patient_id", id).eq("is_private", false),
  ]);

  // Nem todo terapeuta é avaliador: a 1ª avaliação só pode ser agendada para
  // quem o gestor marcou em Gestor › Equipe (profiles.is_evaluator). A grade
  // de sessões (etapa 4) continua usando a lista completa.
  const evaluatorTherapists = (therapists ?? []).filter((t) => t.is_evaluator);

  const insurerProceduresMap = new Map<string, { code: string; name: string }[]>();
  for (const price of pricesData ?? []) {
    const existing = insurerProceduresMap.get(price.insurer_id) ?? [];
    if (!existing.some((p) => p.code === price.procedure_code)) {
      existing.push({ code: price.procedure_code, name: price.procedure_name });
    }
    insurerProceduresMap.set(price.insurer_id, existing);
  }

  const insurers = (insurersRaw ?? []).map((ins) => ({
    id: ins.id,
    name: ins.name,
    procedures: insurerProceduresMap.get(ins.id) ?? [],
  }));

  const authorizationHistory = (authorizationHistoryRaw ?? []).map((a) => {
    const pi = a.patient_insurance;
    const insurer = Array.isArray(pi) ? pi[0]?.insurers : pi?.insurers;
    const insurerName = Array.isArray(insurer) ? insurer[0]?.name : insurer?.name;
    return {
      id: a.id,
      insurerName: insurerName ?? "—",
      guideNumber: a.guide_number,
      procedureCode: a.procedure_code,
      sessionsUsed: a.sessions_used,
      sessionsAuthorized: a.sessions_authorized,
      validFrom: a.valid_from,
      validTo: a.valid_to,
      status: a.status,
      authorizationPassword: a.authorization_password,
      passwordValidUntil: a.password_valid_until,
    };
  });

  const canUploadDocuments = !!viewerProfile && CAN_UPLOAD_ROLES.includes(viewerProfile.role);
  // Quem pode de fato abrir /supervisao pra usar os links do quadro de
  // próximo passo (ver lib/roles.ts ROLE_ALLOWED_PREFIXES) — recepção não pode,
  // o middleware manda de volta.
  const canNavigateToSupervisao = viewerProfile?.role === "supervisor" || viewerProfile?.role === "gestor";
  // Quadro "Próximo passo": todos veem o status; só recepção/gestor agem.
  const canActOnJourney = viewerProfile?.role === "recepcao" || viewerProfile?.role === "gestor";

  // Passo 1: o cartão da Fila, para o contato mais recente deste paciente.
  const needsPlanRequest = journey.key === "aguardando_envio_guia" || journey.key === "aguardando_autorizacao";
  const planDraft =
    needsPlanRequest && canActOnJourney && journeyDrafts?.[0] ? await getSingleRegistrationDraft(supabase, journeyDrafts[0].id) : null;

  // Guia que o plano já autorizou e que ainda não está no prontuário.
  const guideDraft = (journeyDrafts ?? []).find((d) => d.authorized_guide) ?? journeyDrafts?.[0];
  const knownGuide = parseAuthorizedGuide(guideDraft?.authorized_guide) ?? suggestedGuideFromExtraction(guideDraft?.extracted);
  const knownProcedures = knownGuide?.procedures.length
    ? knownGuide.procedures.map((p) => ({ code: p.code, sessions: String(p.quantity) }))
    : [{ code: knownGuide?.procedure_code ?? "", sessions: String(knownGuide?.sessions_authorized ?? "") }];
  const guideInitial = {
    insurerId: (healthPlans?.length === 1 && healthPlans[0].insurer_id) || "",
    // "AUT-…" e "AVAL" eram preenchidos pelo sistema, não pelo plano: não voltam como dado.
    guideNumber: knownGuide?.guide_number?.startsWith("AUT-") ? "" : (knownGuide?.guide_number ?? ""),
    procedures: knownProcedures.map((p) => (p.code === "AVAL" ? { code: "", sessions: "" } : p)),
    validFrom: knownGuide?.valid_from ?? new Date().toLocaleDateString("en-CA", { timeZone: CLINIC_TIMEZONE }),
    validTo: knownGuide?.valid_to ?? "",
    password: knownGuide?.authorization_password ?? "",
    passwordValidUntil: knownGuide?.password_valid_until ?? "",
    cid: patient.cid ?? "",
  };
  const guidePending =
    !activeAuthorization &&
    (journeyDrafts ?? []).some((d) => d.plan_authorized_at && !d.authorization_id && !d.authorization_waived);

  const isPtsStage = ["criar_pts", "revisar_pts", "marcar_sessao", "aguardando_sessao"].includes(journey.key);
  const newPlanHref = `/supervisao/planos/novo?paciente=${patient.id}`;
  let journeyHref: string | null = null;
  let journeyWaiting: string | null = null;
  if (journey.key === "criar_pts") {
    if (canNavigateToSupervisao) journeyHref = newPlanHref;
    else journeyWaiting = "Aguardando a supervisão criar o PTS.";
  } else if (journey.key === "revisar_pts") {
    if (canNavigateToSupervisao) journeyHref = "/supervisao?tab=planos";
    else journeyWaiting = "Aguardando a supervisão aprovar.";
  } else if (journey.key === "marcar_sessao") {
    if (canActOnJourney || canNavigateToSupervisao) journeyHref = `/recepcao#nova-sessao:${patient.id}`;
  } else if (!canActOnJourney) {
    if (canNavigateToSupervisao && (journey.key === "agendar_avaliacao" || journey.key === "avaliacao_agendada")) {
      journeyHref = "/supervisao?tab=agenda1a";
    } else if (journey.key === "registrar_guia") {
      journeyWaiting = "Aguardando a recepção registrar a guia.";
    }
  }

  const pendingAbsenceReports: PendingAbsenceReport[] = (pendingAbsenceRaw ?? []).map((r) => ({
    id: r.id,
    appointmentStartsAt: r.appointments!.starts_at,
    reasonCategory: r.reason_category,
    reasonText: r.reason_text,
    hasAttachment: r.attachment_storage_path !== null,
    reportedByName:
      (Array.isArray(r.profiles) ? r.profiles[0]?.full_name : r.profiles?.full_name) ?? "Responsável",
  }));

  const frequency: FrequencyDay[] = (recentAppointments ?? [])
    .slice()
    .reverse()
    .map((a) => ({
      id: a.id,
      colorVar: (APPOINTMENT_STATUS_STYLE[a.status] ?? APPOINTMENT_STATUS_STYLE.agendada).colorVar,
      title: `${fmtDate(a.starts_at)} · ${(APPOINTMENT_STATUS_STYLE[a.status] ?? {}).label ?? a.status}`,
    }));

  const goalRows: GoalRow[] = (goals ?? []).map((g) => ({
    id: g.id,
    title: g.description,
    domain: g.domain,
    criterion: g.criterion,
    status: g.status,
  }));

  const planStatusLabel = treatmentPlan
    ? treatmentPlan.status === "aprovado" && treatmentPlan.approved_at
      ? `aprovado ${fmtDate(treatmentPlan.approved_at)}`
      : treatmentPlan.status
    : null;

  const notes: EvolutionNote[] = (notesRaw ?? []).map((n) => ({
    id: n.id,
    date: fmtDate(n.appointments!.starts_at),
    version: n.version,
    therapistName:
      (Array.isArray(n.profiles) ? n.profiles[0]?.full_name : n.profiles?.full_name) ?? "—",
    freeText: n.free_text,
    structured: n.structured as SessionNoteStructured | null,
    appointmentId: n.appointment_id,
  }));

  const billing: BillingRow[] = (billingItems ?? []).map((b) => ({
    id: b.id,
    date: fmtDate(b.appointments!.starts_at),
    discipline: b.appointments!.discipline,
    amount: b.amount,
    status: b.status,
  }));

  const teamText =
    (teamAccess ?? []).length > 0 ? (
      <div className="flex flex-col gap-0.5">
        {(teamAccess ?? []).map((t) => {
          const profile = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
          return (
            <span key={t.id}>
              {profile?.full_name ?? "—"}
              {profile?.council_type ? ` · ${profile.council_type}` : ""}
            </span>
          );
        })}
      </div>
    ) : (
      <span className="text-ink-faint">Sem terapeuta vinculado ainda.</span>
    );

  const guardianText =
    (guardians ?? []).length > 0 ? (
      <div className="flex flex-col gap-2">
        {(guardians ?? []).map((g) => (
          <span key={g.id}>
            {g.full_name}
            {g.is_emergency_contact && (
              <span className="tag-status st-agendada ml-2">Emergência</span>
            )}
            <br />
            <span className="text-ink-faint">{g.phone}</span>
          </span>
        ))}
      </div>
    ) : (
      <span className="text-ink-faint">Nenhum responsável cadastrado.</span>
    );

  const authorizationText = activeAuthorization ? (
    <span>
      {activeInsurance?.insurerName ?? "Plano de Saúde"} · {activeAuthorization.guideNumber ?? "sem nº de guia"}
      <br />
      <span className="text-ink-faint">
        {activeAuthorization.sessionsUsed} de {activeAuthorization.sessionsAuthorized} sessões usadas · válida
        até {fmtDate(activeAuthorization.validTo)}
      </span>
    </span>
  ) : (
    <span className="text-ink-faint">Sem autorização vigente.</span>
  );

  const documentsContent = (
    <>
      <DocumentsTable documents={mapDocumentRows(documents)} />
      {canUploadDocuments && (
        <div className="mt-4">
          <DocumentUploadForm patientId={patient.id} />
        </div>
      )}
    </>
  );


  const primaryGuardian =
    pickFinancialOrFirst(guardians) ?? null;

  return (
    <main className="flex flex-1 flex-col">
      <PageContainer fullBleed className="max-w-[1600px] 2xl:max-w-[2400px]">
        <div className="mb-2">
          <BackButton
            fallbackHref="/recepcao/pacientes"
            className="text-[13px] font-semibold no-underline text-accent hover:underline"
          >
            ← Voltar
          </BackButton>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-4 xl:col-span-3 2xl:col-span-2">
            <div className="space-y-4 lg:sticky lg:top-4">
              <PatientIdentityBar
                patientId={id}
                patientName={patient.full_name}
                insurance={
                  activeInsurance
                    ? {
                        insurerName: activeInsurance.insurerName,
                        cardNumber: activeInsurance.cardNumber,
                        badgeColor: activeInsurance.badgeColor,
                      }
                    : null
                }
                emergencyContact={
                  primaryGuardian
                    ? { name: primaryGuardian.full_name, phone: primaryGuardian.phone }
                    : null
                }
                variant="sidebar"
                hideName
              />

              {(patient.complaint ||
                patient.cid ||
                patient.support_level ||
                patient.medication ||
                patient.allergies ||
                patient.comorbidities ||
                patient.entry_source) && (
                <div className="rounded-xl border border-paper-line-strong bg-paper p-4 shadow-2xs">
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-faint">
                    Dados Clínicos & Diagnóstico
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">CID</span>
                      <p className="font-semibold text-ink">{patient.cid || "—"}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Suporte</span>
                      <p className="font-semibold text-ink">{patient.support_level || "—"}</p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Comorbidades</span>
                      <p className="font-medium text-ink">{patient.comorbidities || "—"}</p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Medicação e uso</span>
                      <p className="font-medium text-ink">{patient.medication || "—"}</p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Alergias</span>
                      <p className="font-medium text-ink">{patient.allergies || "—"}</p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Queixa Principal</span>
                      <p className="font-medium text-ink">{patient.complaint || "—"}</p>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-semibold text-ink-faint">Origem do Contato</span>
                      <p className="text-ink-soft">{patient.entry_source || "—"}</p>
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-paper-line-strong bg-paper p-4 shadow-2xs">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-faint">Endereço</h3>
                <div className="text-xs">
                  {patient.address_logradouro || patient.address_numero || patient.address_bairro ? (
                    <>
                      <p className="font-semibold text-ink">
                        {[patient.address_logradouro, patient.address_numero].filter(Boolean).join(", ")}
                        {patient.address_complemento ? ` — ${patient.address_complemento}` : ""}
                      </p>
                      <p className="text-ink-soft">
                        {[patient.address_bairro, patient.address_cidade && patient.address_uf
                          ? `${patient.address_cidade}/${patient.address_uf}`
                          : patient.address_cidade || patient.address_uf]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {patient.address_cep && <p className="text-ink-faint">CEP {patient.address_cep}</p>}
                    </>
                  ) : (
                    <p className="text-ink-faint">Não informado</p>
                  )}
                </div>
              </div>

              {(guardians ?? []).length > 1 && (
                <div className="rounded-xl border border-paper-line bg-paper p-3 shadow-2xs">
                  <span className="text-[11px] font-semibold text-ink-faint">Outros Responsáveis:</span>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {(guardians ?? [])
                      .filter((g) => !g.is_emergency_contact)
                      .map((g) => (
                        <form
                          key={g.id}
                          action={async () => {
                            "use server";
                            await setEmergencyContact(patient.id, g.id);
                          }}
                        >
                          <button type="submit" className="btn btn-ghost text-xs w-full justify-start text-left">
                            📍 Definir {g.full_name} como emergência
                          </button>
                        </form>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </aside>

          <div className="space-y-6 lg:col-span-8 xl:col-span-9 2xl:col-span-10">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-line pb-4">
              <EditRegistrationButton
                  kicker={
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                      {patient.birth_date ? `Nasc. ${fmtDate(`${patient.birth_date}T00:00:00`)} · ` : ""}
                      {activeInsurance?.insurerName ?? "Particular"}
                      {activeAuthorization?.guideNumber ? ` · guia ${activeAuthorization.guideNumber}` : ""}
                    </span>
                  }
                  patientId={patient.id}
                  fullName={patient.full_name}
                  birthDate={patient.birth_date}
                  phone={primaryGuardian?.phone ?? null}
                  guardianId={primaryGuardian?.id ?? null}
                  complaint={patient.complaint}
                  cid={patient.cid}
                  supportLevel={patient.support_level}
                  medication={patient.medication}
                  allergies={patient.allergies}
                  comorbidities={patient.comorbidities}
                  entrySource={patient.entry_source}
                  address={{
                    cep: patient.address_cep,
                    logradouro: patient.address_logradouro,
                    numero: patient.address_numero,
                    complemento: patient.address_complemento,
                    bairro: patient.address_bairro,
                    cidade: patient.address_cidade,
                    uf: patient.address_uf,
                  }}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/recepcao/pacientes/${patient.id}/gestao`} className="btn btn-secondary text-xs">
                  Planos de Saúde & Cobranças
                </Link>
                <Link href={`/recepcao#nova-sessao:${patient.id}`} className="btn btn-primary text-xs">
                  + Nova sessão
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-6">
            {journey.key !== "ativo" && (
              <div id="proximo-passo" className="card scroll-mt-6">
                <div className="card-kicker">Próximo passo</div>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <StageChecklist journey={journey} actionHref={journeyHref} waiting={journeyWaiting} hideStatus={!!planDraft} />
                  <div className="flex flex-col gap-4">
                    {planDraft && (
                      <PlanRequestStep
                        item={buildFilaItem(
                          draftToFilaSource(planDraft, {
                            id: planDraft.id,
                            patientName: patient.full_name,
                            assignedToId: null,
                            assignedToName: null,
                            overdue: false,
                            postponed: false,
                          }),
                          new Date().getTime(),
                        )}
                        detail={toFilaDetail(planDraft)}
                      />
                    )}
                    {canActOnJourney && journey.key === "agendar_avaliacao" && (
                      <StageActionForm action={scheduleEvaluation.bind(null, patient.id)} submitLabel="Agendar avaliação">
                        <select name="therapist_id" required className="input" disabled={evaluatorTherapists.length === 0}>
                          <option value="">Terapeuta avaliador</option>
                          {evaluatorTherapists.map((t) => (
                            <option key={t.id} value={t.id}>{t.full_name}</option>
                          ))}
                        </select>
                        {evaluatorTherapists.length === 0 && (
                          <p className="text-sm text-ink-soft">
                            Nenhum terapeuta está habilitado como avaliador. O gestor marca essa qualificação em Gestor › Equipe.
                          </p>
                        )}
                        <select name="room_id" required className="input">
                          <option value="">Sala</option>
                          {(rooms ?? []).map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                        <input type="date" name="date" required className="input" />
                        <input type="time" name="time" required className="input" />
                      </StageActionForm>
                    )}
                    {canActOnJourney && journey.key === "avaliacao_agendada" && (
                      <StageActionForm action={markEvaluationDone.bind(null, patient.id)} submitLabel="Marcar avaliação como realizada">
                        <p className="text-sm text-ink-soft">Confirma que a avaliação já aconteceu?</p>
                      </StageActionForm>
                    )}
                    {canActOnJourney && journey.key === "registrar_guia" && (
                      <GuideStep patientId={patient.id} insurers={insurers} initial={guideInitial} />
                    )}
                    {canActOnJourney && guidePending && journey.key !== "registrar_guia" && !needsPlanRequest && (
                      <details className="rounded-lg border border-status-pending-text/60 p-3">
                        <summary className="cursor-pointer text-sm font-semibold text-status-pending-text">
                          Guia pendente de cadastro: anexar ou preencher
                        </summary>
                        <div className="mt-3">
                          <GuideStep patientId={patient.id} insurers={insurers} initial={guideInitial} />
                        </div>
                      </details>
                    )}
                    {canNavigateToSupervisao && journey.key === "registrar_guia" && (
                      <Link href={newPlanHref} className="btn btn-secondary self-start no-underline">
                        Criar PTS
                      </Link>
                    )}
                    {isPtsStage && viewerProfile?.role === "gestor" && (
                      <details>
                        <summary className="cursor-pointer text-sm font-semibold text-ink-soft">Mais ações</summary>
                        <div className="mt-2">
                          <StageActionForm action={markPatientActiveDirectly.bind(null, patient.id)} submitLabel="Ativar sem 1ª sessão">
                            <p className="text-sm text-ink-soft">Ativa o paciente sem PTS aprovado ou sessão realizada.</p>
                          </StageActionForm>
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              </div>
            )}

            <PatientTabs
              frequency={frequency}
              goals={goalRows}
              planStatusLabel={planStatusLabel}
              guardianText={guardianText}
              authorizationText={authorizationText}
              teamText={teamText}
              notes={notes}
              documentsContent={documentsContent}
              billing={billing}
              abaPrograms={abaPrograms}
              behaviorCatalog={behaviorCatalog}
              goalDescriptionById={goalDescriptionById}
              paddingClassName="px-0"
              patientId={patient.id}
              initialHasPendingPtsNotice={hasPendingPtsNotice}
            />
            </div>

            <div className="min-w-0 space-y-6">
            {pendingAbsenceReports.length > 0 && (
              <div className="card">
                <div className="card-kicker">Faltas informadas pela família</div>
                <AbsenceReportsList patientId={patient.id} reports={pendingAbsenceReports} />
              </div>
            )}

            <div id="guias" className="scroll-mt-6 card">
              <div className="mb-3.5 flex items-center justify-between gap-3">
                <div className="card-kicker">Guias</div>
                <NewAuthorizationToggle patientId={patient.id} insurers={insurers} />
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>Plano de Saúde</th>
                    <th>Nº guia / senha</th>
                    <th>Procedimento</th>
                    <th>Sessões</th>
                    <th>Vigência</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {authorizationHistory.map((a) => {
                    const style = AUTHORIZATION_STATUS_STYLE[a.status] ?? AUTHORIZATION_STATUS_STYLE.pendente;
                    return (
                      <tr key={a.id}>
                        <td className="font-semibold">{a.insurerName}</td>
                        <td>
                          {a.guideNumber ?? "—"}
                          {a.authorizationPassword && (
                            <span className="text-ink-faint">
                              {" "}
                              · senha {a.authorizationPassword}
                              {a.passwordValidUntil && ` (até ${fmtDate(`${a.passwordValidUntil}T00:00:00`)})`}
                            </span>
                          )}
                        </td>
                        <td>{a.procedureCode}</td>
                        <td>
                          {a.sessionsUsed} de {a.sessionsAuthorized}
                        </td>
                        <td>
                          {fmtDate(`${a.validFrom}T00:00:00`)} – {fmtDate(`${a.validTo}T00:00:00`)}
                        </td>
                        <td>
                          <span className={`tag-status ${style.tagClass}`}>{style.label}</span>
                        </td>
                      </tr>
                    );
                  })}
                  {authorizationHistory.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-ink-faint">
                        Nenhuma guia cadastrada ainda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="card">
              <div className="card-kicker">Mural da família</div>
              <ul className="flex flex-col gap-3">
                {feedPosts.map((post) => (
                  <li key={post.id} className="rounded-md border border-paper-line-strong bg-paper px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">{post.authorName}</span>
                      <span className="text-xs text-ink-faint">
                        {fmtDateTime(post.createdAt, CLINIC_TIMEZONE)}
                      </span>
                    </div>
                    {post.body && <p className="mt-1 text-ink-soft">{post.body}</p>}
                    {post.media.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {post.media.map((m) =>
                          m.mimeType.startsWith("image/") ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={m.id}
                              src={m.url}
                              alt=""
                              className="h-24 w-24 rounded-md object-cover"
                            />
                          ) : (
                            <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost text-xs">
                              Abrir anexo
                            </a>
                          ),
                        )}
                      </div>
                    )}
                  </li>
                ))}
                {feedPosts.length === 0 && <li className="text-sm text-ink-faint">Nenhum recado publicado ainda.</li>}
              </ul>
              {canUploadDocuments && (
                <div className="mt-4">
                  <FeedPostForm patientId={patient.id} />
                </div>
              )}
            </div>
            </div>
            </div>
          </div>
        </div>
      </PageContainer>
    </main>
  );
}
