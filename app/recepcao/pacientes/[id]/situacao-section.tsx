import Link from "next/link";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { PatientTabs, type FrequencyDay, type GoalRow, type EvolutionNote, type BillingRow } from "@/components/prontuario/patient-tabs";
import { StageChecklist } from "@/components/stage-checklist";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { getPatientJourney } from "@/lib/patient-journey";
import type { getPatientIdentitySummary } from "@/lib/patient-identity";
import { APPOINTMENT_STATUS_STYLE, AUTHORIZATION_STATUS_STYLE } from "@/lib/appointment-status-style";
import { getFeedPosts } from "@/lib/feed-posts";
import { getPatientAbaLearningCurves } from "@/lib/patient-metrics";
import { fmtDate as fmtDateShared, fmtDateTime } from "@/lib/format";
import { getBehaviorCatalog } from "@/lib/behavior-catalog";
import { getMetasTrabalhadas, type SessionNoteStructured } from "@/lib/session-note-fields";
import { StageActionForm } from "./stage-action-form";
import { DocumentsTable } from "@/components/prontuario/documents-table";
import { mapDocumentRows } from "@/lib/patient-dossier";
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
import { scheduleEvaluation, markEvaluationDone, markPatientActiveDirectly } from "./stage-actions";

// Papéis que a RLS de `documents` permite escrever (clínica inteira, ou
// terapeuta vinculado ao paciente). Mostrar o formulário pra esses papéis é
// só conveniência de UI — a RLS já é o portão real do INSERT.
const CAN_UPLOAD_ROLES = ["gestor", "supervisor", "recepcao", "terapeuta"];

const fmtDate = (iso: string | null | undefined) => fmtDateShared(iso, CLINIC_TIMEZONE);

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

type Patient = { id: string; full_name: string; status: string | null; birth_date: string; evaluated_at: string | null; first_session_at: string | null; cid: string | null };
type Identity = Awaited<ReturnType<typeof getPatientIdentitySummary>>;

/**
 * Bloco "Situação do paciente" (próximo passo, prontuário, guias, mural). Carrega depois
 * do cadastro e das pendências (Suspense na ficha), porque a tarefa de cadastro não depende dele.
 */
export async function SituacaoSection({
  patient,
  userId,
  guardians,
  activeInsurance,
  activeAuthorization,
  healthPlans,
  documents,
}: {
  patient: Patient;
  userId: string | null;
  guardians: { id: string; full_name: string; phone: string; email: string | null; is_emergency_contact: boolean; is_financial: boolean }[] | null;
  activeInsurance: Identity["insurance"];
  activeAuthorization: Identity["activeAuthorization"];
  healthPlans: { insurer_id: string | null }[];
  documents: unknown;
}) {
  const supabase = await createClient();
  const id = patient.id;

  const [
    journey,
    { data: therapists },
    { data: rooms },
    { data: insurersRaw },
    { data: pricesData },
    { data: authorizationHistoryRaw },
    viewerProfile,
    feedPosts,
    { data: pendingAbsenceRaw },
    { data: recentAppointments },
    { treatmentPlan, goals },
    { data: teamAccess },
    { data: billingItems },
    hasPendingPtsNotice,
    { notesRaw, goalDescriptionById },
    behaviorCatalog,
    abaPrograms,
    { data: journeyDrafts },
  ] = await Promise.all([
    getPatientJourney(supabase, patient as Parameters<typeof getPatientJourney>[1]),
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
    // Catálogo de procedimentos por convênio: vira dropdown no formulário de guia.
    supabase.from("insurer_price_tables").select("insurer_id, procedure_code, procedure_name").order("procedure_code"),
    supabase
      .from("authorizations")
      .select(
        "id, guide_number, procedure_code, sessions_authorized, sessions_used, valid_from, valid_to, status, authorization_password, password_valid_until, patient_insurance!inner(patient_id, insurers(name))",
      )
      .eq("patient_insurance.patient_id", id)
      .order("valid_from", { ascending: false }),
    userId
      ? supabase
          .from("profiles")
          .select("role")
          .eq("id", userId)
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
  ]);

  // Nem todo terapeuta é avaliador: a 1ª avaliação só pode ser agendada para
  // quem o gestor marcou em Gestor › Equipe (profiles.is_evaluator).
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
  // Quem pode de fato abrir /supervisao pra usar os links do quadro de próximo passo.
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
            {g.is_emergency_contact && <span className="tag-status st-agendada ml-2">Emergência</span>}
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
      <DocumentsTable documents={mapDocumentRows(documents as Parameters<typeof mapDocumentRows>[0])} />
      {canUploadDocuments && (
        <div className="mt-4">
          <DocumentUploadForm patientId={patient.id} />
        </div>
      )}
    </>
  );

  return (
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
                  <span className="text-xs text-ink-faint">{fmtDateTime(post.createdAt, CLINIC_TIMEZONE)}</span>
                </div>
                {post.body && <p className="mt-1 text-ink-soft">{post.body}</p>}
                {post.media.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {post.media.map((m) =>
                      m.mimeType.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={m.id} src={m.url} alt="" className="h-24 w-24 rounded-md object-cover" />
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
  );
}

/** Esqueleto enquanto a situação carrega. */
export function SituacaoSkeleton() {
  return (
    <div className="grid animate-pulse grid-cols-1 gap-6 2xl:grid-cols-2" aria-busy="true" aria-label="Carregando situação do paciente">
      <div className="h-64 rounded-xl bg-paper-line" />
      <div className="h-64 rounded-xl bg-paper-line" />
    </div>
  );
}
