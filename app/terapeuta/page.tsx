import { Suspense } from "react";
import { AvisoDestaques } from "@/components/destaques/aviso";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { redirect } from "next/navigation";
import { RealtimeAppointmentToast } from "@/components/realtime-appointment-toast";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { zonedDateTimeToUtc, todayInTimeZone, nextCalendarDay } from "@/lib/timezone";
import { lockOn } from "@/lib/locks-server";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";
import { TodaySessionsList } from "./today-sessions-list";
import { TodayEvaluationsSection } from "./avaliacao-naturalistica/today-section";
import { MeusAvaliadosSection } from "./avaliados-section";
import { PendingDevolutivasSection } from "./devolutiva/pending-section";
import { PatientFeedbackButton } from "../supervisao/patient-feedback-modal";
import { BrandLockup } from "@/components/brand/brand-lockup";

function capitalize(s: string): string {
  return s.length > 0 ? s[0].toUpperCase() + s.slice(1) : s;
}

function capitalizeName(name: string): string {
  return name
    .split(" ")
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word))
    .join(" ");
}

export const dynamic = "force-dynamic";

export default async function TerapeutaPage({
  searchParams,
}: {
  searchParams: Promise<{ therapist?: string }>;
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, role, active, is_evaluator")
    .eq("id", user.id)
    .maybeSingle();

  // Gestor/supervisor têm visão ampla por clinic_id (PRD §4) e podem
  // escolher qual terapeuta olhar. Terapeuta só vê a própria agenda — sem
  // seletor, sem possibilidade de ver de outro. Qualquer outro papel aqui
  // não deveria acontecer (o proxy.ts já restringe por ROLE_HOME), mas
  // negamos acesso defensivamente.
  const canChooseTherapist = profile?.role === "gestor" || profile?.role === "supervisor";

  if (!profile || (profile.role !== "terapeuta" && !canChooseTherapist)) {
    redirect("/");
  }

  const temIncentivo = participaDoIncentivo(profile.id);
  let therapists: { id: string; full_name: string }[] | null = null;
  let therapistId: string;

  if (canChooseTherapist) {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true)
      .order("full_name");
    therapists = data;

    const { therapist: requestedTherapistId } = await searchParams;
    therapistId =
      therapists?.some((t) => t.id === requestedTherapistId)
        ? requestedTherapistId!
        : (therapists?.[0]?.id ?? "");
  } else {
    therapistId = profile.id;
  }

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const dayStart = zonedDateTimeToUtc(today, "00:00", CLINIC_TIMEZONE).toISOString();
  const dayEnd = zonedDateTimeToUtc(nextCalendarDay(today), "00:00", CLINIC_TIMEZONE).toISOString();

  const { data: todaySessions } = therapistId
    ? await supabase
        .from("appointments")
        .select(
          "id, patient_id, starts_at, ends_at, discipline, status, checkin_at, attendance_started_at, checkout_at, is_evaluation, is_provisional, is_patient_feedback, patients(full_name), rooms(name)",
        )
        .eq("therapist_id", therapistId)
        .gte("starts_at", dayStart)
        .lt("starts_at", dayEnd)
        .not("status", "in", NON_OCCURRED_IN_FILTER)
        .order("starts_at")
    : { data: null };

  // Anti-join: só realizadas sem nenhuma evolução, numa consulta.
  // shortcut: o PostgREST corta em 1000 linhas; paginar se um terapeuta acumular mais que isso de pendências.
  const { data: pendingRows } = therapistId
    ? await supabase
        .from("appointments")
        .select("id, starts_at, patients(full_name), session_notes(id)")
        .eq("therapist_id", therapistId)
        .eq("status", "realizada")
        .is("session_notes", null)
        .order("starts_at", { ascending: true })
    : { data: null };
  const pending = pendingRows ?? [];

  // Reavaliação semestral (PRD §2): refresh_reassessment_alerts() (pg_cron
  // diário) já marca como 'notificado' quem entrou na janela de
  // antecedência — aqui só listamos, sem recalcular nada. A RLS de
  // reassessment_alerts já restringe a pacientes vinculados a este
  // terapeuta (ou clínica inteira, se gestor/supervisor).
  const { data: reassessmentAlerts } = await supabase
    .from("reassessment_alerts")
    .select("id, due_date, patients(full_name)")
    .eq("status", "notificado")
    .order("due_date");

  const viewingTherapistName = canChooseTherapist
    ? (therapists?.find((t) => t.id === therapistId)?.full_name ?? profile.full_name)
    : profile.full_name;
  const firstName = viewingTherapistName.split(" ")[0] ?? viewingTherapistName;

  const todayLabel = capitalize(
    new Date(`${today}T12:00:00`).toLocaleDateString("pt-BR", {
      timeZone: CLINIC_TIMEZONE,
      weekday: "long",
      day: "numeric",
      month: "short",
    }),
  ).replace(/\.$/, "");

  const pendingNoteIds = pending.map((a) => a.id);

  return (
    <main className="flex flex-1 flex-col">
      <header
        style={{ background: "var(--color-accent)", color: "var(--color-bg)" }}
        className="px-5 pb-5 pt-7 sm:px-10 md:py-4"
      >
        <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-3.5 md:flex-row md:items-center md:justify-between md:gap-4">
          <div className="flex items-center gap-2.5 md:gap-4">
            <BrandLockup module="Terapeuta" size="sm" />
            <div className="hidden h-5 w-px bg-white/25 md:block" aria-hidden />
            <div className="hidden items-baseline gap-2.5 md:flex">
              <h1
                style={{ fontFamily: "var(--font-heading)" }}
                className="m-0 text-xl font-semibold leading-tight text-inherit"
              >
                Olá, {firstName}
              </h1>
              <span className="text-sm opacity-75">· {todayLabel}</span>
            </div>
            <span className="ml-auto flex items-center gap-1.5 text-sm md:hidden" style={{ color: "var(--color-bg)" }}>
              <svg width="12" height="12" viewBox="0 0 256 256" fill="none" aria-hidden>
                <path
                  d="M226 76a58 58 0 0 0-108-24 46 46 0 0 0-62 44 42 42 0 0 0 4 84h164a48 48 0 0 0 2-96Z"
                  fill="var(--color-success)"
                />
                <path
                  d="M96 136l24 24 40-48"
                  stroke="var(--color-bg)"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              sincronizado
            </span>
          </div>
          <div className="md:hidden">
            <div className="text-sm opacity-70">{todayLabel}</div>
            <h1
              style={{ fontFamily: "var(--font-heading)" }}
              className="m-0 text-[28px] font-semibold leading-tight text-inherit"
            >
              Olá, {firstName}
            </h1>
          </div>
          <span className="hidden items-center gap-1.5 text-sm md:flex" style={{ color: "var(--color-bg)" }}>
            <svg width="12" height="12" viewBox="0 0 256 256" fill="none" aria-hidden>
              <path
                d="M226 76a58 58 0 0 0-108-24 46 46 0 0 0-62 44 42 42 0 0 0 4 84h164a48 48 0 0 0 2-96Z"
                fill="var(--color-success)"
              />
              <path
                d="M96 136l24 24 40-48"
                stroke="var(--color-bg)"
                strokeWidth="16"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            sincronizado
          </span>
        </div>
      </header>
      <Suspense fallback={null}>
        <AvisoDestaques href="/terapeuta/metricas" />
      </Suspense>

      <div className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-6 px-5 pb-28 pt-5 sm:px-10 md:pb-10">
        {canChooseTherapist && (
          <form className="flex items-center gap-2 lg:max-w-md" method="get">
            <select name="therapist" defaultValue={therapistId} className="input">
              {(therapists ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-secondary">
              Ver como
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.85fr)] lg:items-start lg:gap-8">
          <div className="flex min-w-0 flex-col gap-7">
            {profile.active !== false && <TodayEvaluationsSection />}
            {profile.active !== false && profile.is_evaluator === true && <PendingDevolutivasSection />}
            {profile.is_evaluator === true && <MeusAvaliadosSection supabase={supabase} therapistId={profile.id} />}

            <section>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h6 style={{ color: "var(--color-accent-2-600)" }}>
                  Sessões de hoje
                </h6>
                <div className="flex flex-wrap items-center gap-3">
                  <PatientFeedbackButton />
                  <a
                    href="/terapeuta/agenda"
                    className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline md:hidden"
                  >
                    🗓 Minha agenda
                  </a>
                  <a
                    href="/terapeuta/prontuario"
                    className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline md:hidden"
                  >
                    📋 Prontuário & Auditoria
                  </a>
                  <a
                    href="/terapeuta/metricas"
                    className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  >
                    🏅 Destaques
                  </a>
                  <a
                    href="/terapeuta/repasse"
                    className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  >
                    📄 Meu Extrato de Repasse
                  </a>
                  {(await temIncentivo) && (
                    <a
                      href="/terapeuta/incentivo"
                      className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                    >
                      🏆 Meu incentivo
                    </a>
                  )}
                </div>
              </div>
              <TodaySessionsList
                requireCheckin={await lockOn(supabase, "checkin_recepcao")}
                sessions={(todaySessions ?? []).map((a) => ({
                  id: a.id,
                  patientId: a.patient_id,
                  isEvaluation: a.is_evaluation,
                  isProvisional: a.is_provisional,
                  isPatientFeedback: a.is_patient_feedback,
                  startsAt: a.starts_at,
                  endsAt: a.ends_at,
                  discipline: a.discipline,
                  roomName: (a.rooms as { name: string } | null)?.name ?? null,
                  patientName: (a.patients as { full_name: string } | null)?.full_name ?? "",
                  status: a.status,
                  checkinAt: a.checkin_at,
                  attendanceStartedAt: a.attendance_started_at,
                  checkoutAt: a.checkout_at,
                }))}
                pendingNoteIds={pendingNoteIds}
              />
            </section>
          </div>

          <aside className="flex flex-col gap-6 lg:sticky lg:top-[76px]">
            {pending.length > 0 && (
              <a
                href="#pendencias"
                className="flex items-center gap-3 px-4 py-3.5 no-underline transition-colors hover:bg-neutral-100 focus-visible:bg-neutral-100"
                style={{ background: "var(--status-agendada-bg)", borderRadius: "var(--radius-md)" }}
              >
                <svg width="20" height="20" viewBox="0 0 256 256" fill="none" className="shrink-0" aria-hidden>
                  <path
                    d="M128 24 8 224h240Z"
                    fill="none"
                    stroke="var(--color-accent-2-700)"
                    strokeWidth="16"
                    strokeLinejoin="round"
                  />
                  <rect x="120" y="96" width="16" height="60" rx="4" fill="var(--color-accent-2-700)" />
                  <circle cx="128" cy="184" r="10" fill="var(--color-accent-2-700)" />
                </svg>
                <span
                  style={{ fontFamily: "var(--font-heading)", color: "var(--color-accent-2-700)" }}
                  className="text-[26px] font-semibold leading-none"
                >
                  {pending.length}
                </span>
                <span className="text-base leading-snug lg:text-sm" style={{ color: "var(--color-accent-2-800)" }}>
                  <strong>{pending.length === 1 ? "evolução pendente" : "evoluções pendentes"}</strong>
                  <br />
                  sessões realizadas sem registro
                </span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 256 256"
                  fill="none"
                  className="ml-auto shrink-0"
                  aria-hidden
                >
                  <path
                    d="M96 48l80 80-80 80"
                    stroke="var(--color-accent-2-700)"
                    strokeWidth="24"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            )}

            <section id="pendencias" className="lg:rounded-xl lg:border lg:border-paper-line lg:bg-paper lg:p-4">
              <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                Evoluções pendentes
              </h6>
              <div className="flex flex-col">
                {pending.map((a) => (
                  <a
                    key={a.id}
                    href={`/terapeuta/evolucao/${a.id}`}
                    className="flex items-center justify-between gap-3 border-b py-3 text-base no-underline last:border-b-0 lg:py-2.5 lg:text-sm"
                    style={{ borderColor: "var(--color-divider)" }}
                  >
                    <span className="font-medium text-ink">
                      {capitalizeName((a.patients as { full_name: string } | null)?.full_name ?? "")}
                    </span>
                    <span className="tag-status st-agendada">
                      {new Date(a.starts_at).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                    </span>
                  </a>
                ))}
                {pending.length === 0 && (
                  <p className="text-base text-ink-faint lg:text-sm">Nenhuma evolução pendente.</p>
                )}
              </div>
            </section>

            <section className="lg:rounded-xl lg:border lg:border-paper-line lg:bg-paper lg:p-4">
              <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                Reavaliações a vencer
              </h6>
              <div className="flex flex-col">
                {(reassessmentAlerts ?? []).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 border-b py-3 text-base last:border-b-0 lg:py-2.5 lg:text-sm"
                    style={{ borderColor: "var(--color-divider)" }}
                  >
                    <span className="font-medium text-ink">
                      {capitalizeName((a.patients as { full_name: string } | null)?.full_name ?? "")}
                    </span>
                    <span className="tag-status st-agendada">
                      até {new Date(`${a.due_date}T00:00:00`).toLocaleDateString("pt-BR")}
                    </span>
                  </div>
                ))}
                {(reassessmentAlerts ?? []).length === 0 && (
                  <p className="text-base text-ink-faint lg:text-sm">Nenhuma reavaliação a vencer.</p>
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>


      {/* Só a sessão real do próprio terapeuta (não a visão "ver como" de
          gestor/supervisor) recebe o toast de chegada na recepção. */}
      {!canChooseTherapist && <RealtimeAppointmentToast therapistId={profile.id} />}
    </main>
  );
}
