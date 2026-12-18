import { maskCpf } from "@/lib/masks";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPlaygroundDetail } from "@/lib/playground/detail";
import type { NaturalisticVisitRecord } from "@/lib/playground/visit-records-pure";
import { playgroundVisitRecords } from "@/lib/playground/visit-records-pure";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { ShieldCheck, Search } from "lucide-react";
import Link from "next/link";
import { logProntuarioAccess } from "./actions";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { ProntuarioSubnav } from "@/components/prontuario/prontuario-subnav";
import { canViewPlaygroundAssessmentsByProfile } from "@/lib/playground/assessment-access-pure";
import { HelpHint } from "@/components/ui/help-hint";
import { InactivatePatientButton } from "@/components/prontuario/inactivate-patient-button";
import { PatientIdentityBar } from "@/components/patient-identity-bar";
import { SearchAsYouTypeInput } from "@/components/search-as-you-type-input";
import { PatientTabs, type EmittedReportRow, type ReportVersionRow } from "@/components/prontuario/patient-tabs";
import { sortReportJourney } from "@/lib/playground/report-version-pure";
import { DocumentsTable } from "@/components/prontuario/documents-table";
import { DocumentUploadForm } from "@/components/prontuario/document-upload-form";
import { checkHasPendingPtsNotice } from "@/components/prontuario/notify-pts-actions";
import { getPatientDossier } from "@/lib/patient-dossier";
import { getPatientIdentitySummary } from "@/lib/patient-identity";
import { getBehaviorCatalog } from "@/lib/behavior-catalog";
import { getMetasTrabalhadas, type SessionNoteStructured } from "@/lib/session-note-fields";
import { getAnamneseSummary } from "@/lib/anamnese-fields";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

type TimelineItem = {
  id: string;
  date: string;
  type: string;
  author: string;
  summary: string;
  detail: string;
};

function fmt(dateIso: string) {
  return new Date(dateIso).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE, dateStyle: "short", timeStyle: "short" });
}

function truncate(text: string | null | undefined, max = 220) {
  if (!text) return "Sem resumo registrado.";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export default async function ProntuarioUnificadoPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; p?: string }>;
}) {
  const { q, p } = await searchParams;
  return <ProntuarioUnificadoView q={q} patientId={p} />;
}

/**
 * Corpo do prontuário. `embedded` = dentro do hub do paciente
 * (/gestor/pacientes/[id]): o paciente já vem escolhido pela rota, então
 * some o seletor lateral e o título.
 */
export async function ProntuarioUnificadoView({
  q,
  patientId: selectedPatientId,
  embedded = false,
}: {
  q?: string;
  patientId?: string;
  embedded?: boolean;
}) {
  const supabase = await createClient();

  const viewerPromise = supabase.auth.getUser().then(async ({ data: { user } }) =>
    user ? (await supabase.from("profiles").select("role, is_evaluator").eq("id", user.id).maybeSingle()).data : null,
  );

  let patientQuery = supabase
    .from("patients")
    .select("id, full_name, cpf, birth_date, status")
    .eq("clinic_id", DEV_CLINIC_ID)
    .neq("status", "interessado") // interessado ainda não é paciente (sem prontuário)
    .order("full_name", { ascending: true })
    .limit(30);

  if (q && q.trim()) {
    patientQuery = patientQuery.ilike("full_name", `%${q.trim()}%`);
  }

  // Embutido não mostra o seletor lateral: o paciente é buscado só pelo id, abaixo.
  const [viewerProfile, patientRows] = await Promise.all([
    viewerPromise,
    embedded ? null : patientQuery.then((r) => r.data),
  ]);
  const showPlaygroundTab = canViewPlaygroundAssessmentsByProfile(viewerProfile);
  const patientList = patientRows ?? [];
  let selectedPatient = selectedPatientId ? patientList.find((p) => p.id === selectedPatientId) ?? null : null;
  // A lista da esquerda traz só 30 pacientes (ordem alfabética): o link direto
  // `?p=<id>` do painel de leads do WhatsApp ("Abrir prontuário") não pode
  // depender de o paciente estar entre os 30 primeiros.
  if (selectedPatientId && !selectedPatient) {
    const { data: byId } = await supabase
      .from("patients")
      .select("id, full_name, cpf, birth_date, status")
      .eq("clinic_id", DEV_CLINIC_ID)
      .neq("status", "interessado")
      .eq("id", selectedPatientId)
      .maybeSingle();
    selectedPatient = byId ?? null;
  }

  let timeline: TimelineItem[] = [];
  let signedNotesCount = 0;
  let totalNotesCount = 0;
  let emittedReports: EmittedReportRow[] = [];
  let reportVersions: ReportVersionRow[] = [];

  // Ficha completa embutida no quadro principal (mesmo conteúdo de
  // /terapeuta/paciente/[patientId], mas com financeiro incluído — a
  // Supervisão vê valores de convênio, diferente do terapeuta) — ao
  // selecionar um paciente à esquerda a supervisão já cai direto na ficha,
  // sem precisar navegar para outra tela.
  let dossier: Awaited<ReturnType<typeof getPatientDossier>> | null = null;
  let identity: Awaited<ReturnType<typeof getPatientIdentitySummary>> | null = null;
  let behaviorCatalog: Awaited<ReturnType<typeof getBehaviorCatalog>> = [];
  let hasPendingPtsNotice = false;
  let naturalistic: NaturalisticVisitRecord[] = [];
  const goalDescriptionById = new Map<string, string>();

  if (selectedPatient) {
    // Antes das consultas: a contagem de acessos abaixo inclui este.
    await logProntuarioAccess(selectedPatient.id);

    const [dossierRes, identityRes, catalogRes, ptsRes, assessmentsRes, meetingsRes, reportsRes, playgroundSeries] = await Promise.all([
      getPatientDossier(supabase, selectedPatient.id, { includeBilling: true, notesLimit: 20 }),
      getPatientIdentitySummary(supabase, selectedPatient.id),
      getBehaviorCatalog(supabase, { activeOnly: false }),
      checkHasPendingPtsNotice(selectedPatient.id),
      supabase
        .from("protocol_assessments")
        .select("id, assessed_at, scores, source, protocols(name), profiles!assessed_by(full_name)")
        .eq("patient_id", selectedPatient.id)
        .order("assessed_at", { ascending: false })
        .limit(10),
      supabase
        .from("meetings")
        .select("id, held_at, kind, decisions, minutes, profiles!conducted_by(full_name)")
        .eq("patient_id", selectedPatient.id)
        .order("held_at", { ascending: false })
        .limit(10),
      supabase
        .from("report_emissions")
        .select("id, issued_at, issued_by_name, issued_by_role, document_id, version")
        .eq("patient_id", selectedPatient.id)
        .order("issued_at", { ascending: false })
        .limit(50),
      // Admin: a RLS limita o supervisor; o acesso já é restrito por showPlaygroundTab.
      showPlaygroundTab ? getPlaygroundDetail(createAdminClient(), selectedPatient.id) : Promise.resolve([]),
    ]);
    naturalistic = playgroundVisitRecords(playgroundSeries);

    // A aba de evolução mostra 10; a linha do tempo, 20.
    dossier = { ...dossierRes, notes: dossierRes.notes.slice(0, 10) };
    identity = identityRes;
    behaviorCatalog = catalogRes;
    hasPendingPtsNotice = ptsRes;
    const documentRows = dossier.documentRows.slice(0, 10);

    const notes = dossier.noteRows;
    totalNotesCount = notes.length;
    signedNotesCount = notes.filter((n) => n.signed_at).length;

    const noteItems: TimelineItem[] = notes.map((n) => {
      const therapist = Array.isArray(n.profiles) ? n.profiles[0] : n.profiles;
      return {
        id: `note-${n.id}`,
        date: n.created_at_server,
        type: `Evolução Clínica (v${n.version})`,
        author: therapist?.full_name ?? "Terapeuta",
        summary: truncate(n.free_text),
        detail: n.signed_at ? `Assinada em ${fmt(n.signed_at)}` : "Ainda não assinada",
      };
    });

    const assessmentItems: TimelineItem[] = (assessmentsRes.data ?? []).map((a: any) => {
      const protocol = Array.isArray(a.protocols) ? a.protocols[0] : a.protocols;
      const evaluator = Array.isArray(a.profiles) ? a.profiles[0] : a.profiles;
      return {
        id: `assessment-${a.id}`,
        date: a.assessed_at,
        type: `Avaliação de Protocolo — ${protocol?.name ?? "Protocolo"}`,
        author: evaluator?.full_name ?? (a.source === "playground" ? "Equipe de avaliação" : "Avaliador"),
        summary: "Aplicação registrada com pontuações no protocolo.",
        detail: "Ver detalhes na ficha de avaliação do paciente",
      };
    });

    const meetingItems: TimelineItem[] = (meetingsRes.data ?? []).map((m: any) => {
      const conductor = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return {
        id: `meeting-${m.id}`,
        date: m.held_at,
        type: m.kind === "revisao_pts" ? "Reunião — Revisão de PTS" : m.kind === "devolutiva" ? "Reunião — Devolutiva" : `Reunião — ${m.kind}`,
        author: conductor?.full_name ?? "Coordenação Clínica",
        summary: truncate(m.decisions ?? m.minutes),
        detail: "Registro de reunião",
      };
    });

    const documentItems: TimelineItem[] = documentRows.map((d) => {
      const uploader = Array.isArray(d.profiles) ? d.profiles[0] : d.profiles;
      return {
        id: `doc-${d.id}`,
        date: d.uploaded_at,
        type: `Documento — ${d.category}`,
        author: uploader?.full_name ?? "—",
        summary: truncate(d.note, 160) === "Sem resumo registrado." ? "Documento anexado ao prontuário." : truncate(d.note, 160),
        detail: "Documento",
      };
    });

    const anamneseItems: TimelineItem[] = dossier.anamneses.map((a) => ({
      id: `anamnese-${a.id}`,
      date: a.conductedAt,
      type: "1ª Avaliação · Anamnese",
      author: a.evaluatorName,
      summary: truncate(getAnamneseSummary(a)),
      detail: "Registro da 1ª avaliação pelo avaliador",
    }));

    const naturalisticItems: TimelineItem[] = naturalistic.map((v) => ({
      id: `naturalistic-${v.key}`,
      date: v.scheduledStart,
      type: `Avaliação Naturalística · Visita ${v.visitNo}`,
      author: v.authors.join(", ") || "Equipe de avaliação",
      summary: `${v.groups.reduce((n, g) => n + g.items.length, 0)} itens avaliados em ${v.locationName}.`,
      detail: "Avaliação em ambiente naturalístico",
    }));

    timeline = [...noteItems, ...anamneseItems, ...naturalisticItems, ...assessmentItems, ...meetingItems, ...documentItems]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 30);

    emittedReports = (reportsRes.data ?? []).map((r) => ({
      id: r.id,
      issuedAt: fmt(r.issued_at),
      title: "Relatório psicológico de avaliação",
      issuedByName: r.issued_by_name,
      issuedByRole: r.issued_by_role,
      documentId: r.document_id,
    }));

    reportVersions = sortReportJourney(
      (reportsRes.data ?? []).flatMap((r) =>
        r.version == null
          ? []
          : [{ id: r.id, version: r.version, issuedAt: fmt(r.issued_at), issuedByName: r.issued_by_name, issuedByRole: r.issued_by_role, documentId: r.document_id }],
      ),
    );

    const allMetaGoalIds = Array.from(
      new Set(dossier.notes.flatMap((n) => getMetasTrabalhadas(n.structured as SessionNoteStructured | null).map((m) => m.plan_goal_id))),
    );
    if (allMetaGoalIds.length > 0) {
      const { data: metaGoals } = await supabase.from("plan_goals").select("id, description").in("id", allMetaGoalIds);
      for (const g of metaGoals ?? []) goalDescriptionById.set(g.id, g.description);
    }
  }

  const guardianContacts = identity?.guardians ?? [];

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      {!embedded && <ProntuarioSubnav base="/supervisao/prontuario-unificado" activeTab="pacientes" showPlayground={showPlaygroundTab} />}
      <PageContainer>
        {!embedded && <PageHeader hideTitle title="Prontuário Unificado" />}

        <section className={embedded ? "grid grid-cols-1 gap-8" : "grid grid-cols-1 gap-8 lg:grid-cols-[320px_1fr]"}>
          {!embedded && <div className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
            <h4 className="mb-3">Selecionar Paciente</h4>
            <div className="relative mb-4">
              <Search className="absolute left-3 top-2.5 text-ink-faint" size={16} />
              <SearchAsYouTypeInput initialValue={q ?? ""} placeholder="Nome do paciente..." className="input pl-9 text-xs" />
            </div>

            <div className="flex flex-col gap-2">
              {patientList.length === 0 && <p className="text-xs text-ink-faint">Nenhum paciente encontrado.</p>}
              {patientList.map((pt) => {
                const isActive = selectedPatient?.id === pt.id;
                return (
                  <Link
                    key={pt.id}
                    href={`/supervisao/prontuario-unificado?p=${pt.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
                    aria-selected={isActive}
                    className={`block p-3 text-left rounded-lg border text-xs no-underline transition-all ${
                      isActive ? "font-semibold" : "border-neutral-200 hover:bg-neutral-50"
                    }`}
                    style={
                      isActive
                        ? { borderColor: "var(--color-neutral-200)", borderLeft: "4px solid var(--color-accent)", background: "var(--color-accent-100)" }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>{pt.full_name}</span>
                      {!pt.cpf && (
                        <span title="Cadastro incompleto: CPF não informado" className="text-status-pending-text">
                          ⚠
                        </span>
                      )}
                    </div>
                    {pt.cpf && <div className="text-[11px] text-ink-faint">CPF: {maskCpf(pt.cpf)}</div>}
                  </Link>
                );
              })}
            </div>
          </div>}

          <div className="flex flex-col gap-6">
            {!selectedPatient ? (
              <div className="rounded-xl border p-8 text-center text-sm text-ink-faint" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
                Selecione um paciente à esquerda para ver o histórico unificado.
              </div>
            ) : (
              <>
                <div className="rounded-xl border p-5 bg-white shadow-sm w-fit">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink-faint mb-1">
                    <ShieldCheck size={16} className="text-status-positive-text" /> Evoluções Assinadas
                    <HelpHint label="Sobre Evoluções Assinadas" text="Últimas evoluções clínicas registradas." />
                  </div>
                  <div className="text-lg font-bold text-status-positive-text">
                    {signedNotesCount} de {totalNotesCount}
                  </div>
                </div>

                {dossier && (
                  <div className="rounded-xl border shadow-sm overflow-hidden" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
                    <div className="flex justify-end border-b px-4 py-2" style={{ borderColor: "var(--color-neutral-200)" }}>
                      <InactivatePatientButton patientId={selectedPatient.id} inactive={selectedPatient.status === "arquivado"} />
                    </div>
                    <PatientIdentityBar
                      patientId={selectedPatient.id}
                      patientName={selectedPatient.full_name}
                      insurance={identity?.insurance ?? null}
                      emergencyContact={identity?.emergencyContact ?? null}
                    />

                    <PatientTabs
                      key={selectedPatient.id}
                      frequency={dossier.frequency}
                      goals={dossier.goals}
                      planStatusLabel={dossier.planStatusLabel}
                      guardianText={
                        guardianContacts.length > 0 ? (
                          <div className="flex flex-col gap-2">
                            {guardianContacts.map((g) => (
                              <span key={g.guardian_id}>
                                {g.guardian_name}
                                {g.is_emergency_contact && <span className="tag-status st-agendada ml-2">Emergência</span>}
                                <br />
                                <span className="text-ink-faint">{g.phone}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-ink-faint">Nenhum responsável cadastrado.</span>
                        )
                      }
                      authorizationText={
                        identity?.activeAuthorization ? (
                          <span>
                            {identity.insurance?.insurerName ?? "Plano de Saúde"} · {identity.activeAuthorization.guideNumber ?? "sem nº de guia"}
                            <br />
                            <span className="text-ink-faint">
                              {identity.activeAuthorization.sessionsUsed} de {identity.activeAuthorization.sessionsAuthorized} sessões usadas ·
                              válida até {fmt(identity.activeAuthorization.validTo)}
                            </span>
                          </span>
                        ) : (
                          <span className="text-ink-faint">Sem autorização vigente.</span>
                        )
                      }
                      teamText={
                        dossier.teamText.length > 0 ? (
                          <div className="flex flex-col gap-0.5">
                            {dossier.teamText.map((t, i) => (
                              <span key={i}>{t}</span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-ink-faint">Sem terapeuta vinculado ainda.</span>
                        )
                      }
                      notes={dossier.notes.map((n) => ({
                        ...n,
                        href: n.appointmentId ? `/terapeuta/evolucao/${n.appointmentId}` : undefined,
                        historyHref: n.appointmentId ? `/terapeuta/evolucao/${n.appointmentId}/historico` : undefined,
                      }))}
                      anamneses={dossier.anamneses}
                      naturalistic={naturalistic}
                      anamneseHref={`/supervisao/pacientes/${selectedPatient.id}/anamnese`}
                      documentsContent={
                        <>
                          <div className="overflow-x-auto">
                            <DocumentsTable documents={dossier.documents} />
                          </div>
                          <div className="mt-4">
                            <DocumentUploadForm patientId={selectedPatient.id} />
                          </div>
                        </>
                      }
                      billing={dossier.billing ?? undefined}
                      emittedReports={emittedReports}
                      reportVersions={reportVersions}
                      abaPrograms={dossier.abaPrograms}
                      agendaContent={
                        <ul className="flex flex-col gap-2">
                          {dossier.upcoming.map((a) => (
                            <li
                              key={a.id}
                              className="flex items-center justify-between border-b py-3 text-sm"
                              style={{ borderColor: "var(--color-neutral-200)" }}
                            >
                              <span>{fmtDateTime(a.startsAt, CLINIC_TIMEZONE)}</span>
                              <span className="text-ink-faint">
                                {a.discipline} · {a.therapistName}
                              </span>
                            </li>
                          ))}
                          {dossier.upcoming.length === 0 && <p className="text-sm text-ink-faint">Nenhuma sessão futura agendada.</p>}
                        </ul>
                      }
                      behaviorCatalog={behaviorCatalog}
                      goalDescriptionById={goalDescriptionById}
                      paddingClassName="px-6"
                      patientId={selectedPatient.id}
                      initialHasPendingPtsNotice={hasPendingPtsNotice}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </PageContainer>
    </main>
  );
}
