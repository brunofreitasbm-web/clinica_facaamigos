import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { addCalendarDays, shortDate } from "@/lib/calendar-grid";
import { todayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { PageContainer } from "@/components/page-container";
import { findPlaygroundUnit } from "@/lib/playground/units";
import { resolveActivePlaygroundProtocol } from "@/lib/playground/protocol";
import { computeVisitStatus, type PlaygroundVisitStatus } from "@/lib/playground/status";
import { buildSupervisorQueue, computeOnTimeKpi, type QueueItem, type QueueKind } from "@/lib/playground/queue";
import { buildVisitConfirmationLink, formatSentAt } from "@/lib/playground/visit-confirmation-pure";
import { getPlaygroundAssessmentIndex } from "@/lib/playground/assessment-index";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { getSessionProfile } from "@/lib/session-profile";
import { filterAssessmentIndex } from "@/lib/playground/assessment-index-pure";
import { PlaygroundAssessmentIndexList } from "@/components/playground/assessment-index-list";
import type { GuardianContact } from "@/lib/evaluation-recipient-pure";
import { PlaygroundGrid, type GridVisit } from "./playground-grid";
import { LocationsPanel, NewSeriesDialog, QueueRowAction, type RowAction } from "./playground-client";

export const dynamic = "force-dynamic";

const fmtDay = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit" });
const day = (iso: string | null) => (iso ? fmtDay.format(new Date(iso)) : "");

const KIND_TEXT: Record<QueueKind, { title: string; hint: (i: QueueItem) => string; action: RowAction; tone: string }> = {
  atrasada: {
    title: "Avaliação atrasada",
    hint: (i) => `Saiu do playground na visita ${i.visitNo ?? ""} e ninguém preencheu ainda. O caixa do local já está avisado.`,
    action: null,
    tone: "var(--status-falta)",
  },
  conclusao_pendente: {
    title: "Falta concluir a avaliação",
    hint: (i) => `A última visita (${day(i.referenceStart)}) passou sem concluir. Adicione uma visita ou peça ao playground para concluir.`,
    action: "prorrogar",
    tone: "var(--status-falta)",
  },
  confirmar_saida: {
    title: "Saída não confirmada",
    hint: () => "O caixa do playground ainda não marcou a saída da criança.",
    action: null,
    tone: "#b45309",
  },
  nao_feita: {
    title: "Visita sem avaliação",
    hint: (i) => `A visita ${i.visitNo ?? ""} de ${day(i.referenceStart)} aconteceu e não foi avaliada. Remarque a visita.`,
    action: "reagendar",
    tone: "var(--status-falta)",
  },
  faltou: {
    title: "Não compareceu",
    hint: (i) => `A criança não veio na visita ${i.visitNo ?? ""} de ${day(i.referenceStart)}. Remarque a visita.`,
    action: "reagendar",
    tone: "#b45309",
  },
  rascunho: {
    title: "Aguardando o OK",
    hint: () => "Ainda não aparece no PDV. Libere para o playground receber a criança.",
    action: "liberar",
    tone: "var(--color-accent-2-600)",
  },
};

const VISIT_STATUS_LABEL: Record<PlaygroundVisitStatus, string> = {
  futura: "Agendada",
  aguardando_chegada: "Aguardando chegada",
  no_playground: "No playground",
  confirmar_saida: "Confirmar saída",
  avaliar_agora: "Avaliar agora",
  atrasada: "Atrasada",
  registrada_no_prazo: "Registrada",
  registrada_com_atraso: "Registrada com atraso",
  nao_feita: "Não feita",
  faltou: "Faltou",
  cancelada: "Cancelada",
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const fmtTime = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default async function PlaygroundPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; q?: string }>;
}) {
  const supabase = await createClient();
  const now = new Date();
  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const { dia, q } = await searchParams;
  const selectedDay = dia && DAY_RE.test(dia) ? dia : today;

  const [{ data: locationRows }, { data: seriesRows }, { data: patientRows }, { data: slaRows }, allAssessments, activePlaygroundProtocol] =
    await Promise.all([
      supabase.from("playground_locations").select("id, name, pos_unit_id").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("name"),
      supabase
        .from("playground_series")
        .select("id, status, level, total_visits, patient_id, location_id, concluded_at, patients(full_name)")
        .eq("clinic_id", DEV_CLINIC_ID)
        .in("status", ["rascunho", "liberada", "concluida"])
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("patients")
        .select("id, full_name")
        .eq("clinic_id", DEV_CLINIC_ID)
        .neq("status", "arquivado")
        .order("full_name", { ascending: true })
        .limit(1000),
      supabase.from("playground_sla_v").select("month, on_time").eq("clinic_id", DEV_CLINIC_ID),
      // Leitura sem RLS: só depois de conferir quem está vendo.
      getSessionProfile().then(async ({ user }) =>
        user && (await canViewPlaygroundAssessments(supabase, user.id)) ? getPlaygroundAssessmentIndex(createAdminClient()) : [],
      ),
      resolveActivePlaygroundProtocol(supabase, DEV_CLINIC_ID),
    ]);
  const protocolConfig = activePlaygroundProtocol
    ? {
        displayName: activePlaygroundProtocol.displayName,
        levelFieldLabel: activePlaygroundProtocol.levelFieldLabel,
        levelOptions: activePlaygroundProtocol.levelOptions,
        defaultLevel: activePlaygroundProtocol.defaultLevel,
      }
    : undefined;
  const assessmentRows = filterAssessmentIndex(allAssessments, q);

  const locations = locationRows ?? [];
  const dayFrom = zonedDateTimeToUtc(selectedDay, "00:00", CLINIC_TIMEZONE).toISOString();
  const dayTo = zonedDateTimeToUtc(addCalendarDays(selectedDay, 1), "00:00", CLINIC_TIMEZONE).toISOString();
  const { data: dayRows } = await supabase
    .from("playground_visits")
    .select(
      "id, series_id, visit_no, scheduled_start, duration_min, arrived_at, left_at, cancelled_at, confirmation_sent_at, playground_series!inner(location_id, status, total_visits, patient_id, patients(full_name))",
    )
    .is("cancelled_at", null)
    .gte("scheduled_start", dayFrom)
    .lt("scheduled_start", dayTo)
    .order("scheduled_start");
  const dayVisitIds = (dayRows ?? []).map((r) => r.id);
  const { data: dayEntries } = dayVisitIds.length
    ? await supabase.from("playground_entries").select("visit_id, saved_at").in("visit_id", dayVisitIds)
    : { data: [] };
  const dayFirstEntry = new Map<string, string>();
  for (const e of dayEntries ?? []) {
    const cur = dayFirstEntry.get(e.visit_id);
    if (!cur || e.saved_at < cur) dayFirstEntry.set(e.visit_id, e.saved_at);
  }
  const dayPatientIds = [
    ...new Set(
      (dayRows ?? []).flatMap((r) => {
        const s = Array.isArray(r.playground_series) ? r.playground_series[0] : r.playground_series;
        return s?.patient_id ? [s.patient_id] : [];
      }),
    ),
  ];
  const { data: guardianRows } = dayPatientIds.length
    ? await supabase.from("guardians").select("patient_id, full_name, phone, is_financial").in("patient_id", dayPatientIds)
    : { data: [] };
  const guardiansByPatient = new Map<string, GuardianContact[]>();
  for (const g of guardianRows ?? []) {
    const list = guardiansByPatient.get(g.patient_id) ?? [];
    list.push({ full_name: g.full_name, phone: g.phone, is_financial: g.is_financial });
    guardiansByPatient.set(g.patient_id, list);
  }
  const gridVisits: GridVisit[] = (dayRows ?? []).flatMap((r) => {
    const sr = Array.isArray(r.playground_series) ? r.playground_series[0] : r.playground_series;
    if (!sr || !["rascunho", "liberada", "concluida"].includes(sr.status)) return [];
    const p = Array.isArray(sr.patients) ? sr.patients[0] : sr.patients;
    const status = computeVisitStatus(
      {
        scheduledStart: r.scheduled_start,
        durationMin: r.duration_min,
        arrivedAt: r.arrived_at,
        leftAt: r.left_at,
        cancelledAt: r.cancelled_at,
        firstEntryAt: dayFirstEntry.get(r.id) ?? null,
      },
      now,
      CLINIC_TIMEZONE,
    );
    return [
      {
        visitId: r.id,
        seriesId: r.series_id,
        patientId: sr.patient_id,
        locationId: sr.location_id,
        time: fmtTime.format(new Date(r.scheduled_start)),
        patientName: p?.full_name ?? "Criança",
        visitNo: r.visit_no,
        statusLabel: sr.status === "rascunho" ? "Aguardando OK" : VISIT_STATUS_LABEL[status],
        needsRelease: sr.status === "rascunho",
        canExtend: sr.status === "liberada",
        confirmationHref: buildVisitConfirmationLink({
          guardians: guardiansByPatient.get(sr.patient_id) ?? [],
          patientName: p?.full_name ?? "a criança",
          scheduledStartIso: r.scheduled_start,
          unitName: locations.find((l) => l.id === sr.location_id)?.name ?? "",
          timeZone: CLINIC_TIMEZONE,
        }),
        confirmationSentAt: r.confirmation_sent_at ? formatSentAt(r.confirmation_sent_at, CLINIC_TIMEZONE) : null,
      },
    ];
  });
  const gridUnits = locations.flatMap((l) => {
    const u = findPlaygroundUnit(l.pos_unit_id);
    return u ? [{ locationId: l.id, posUnitId: u.posUnitId, name: u.name }] : [];
  });
  const locationName = new Map(locations.map((l) => [l.id, l.name]));
  const series = seriesRows ?? [];
  const seriesIds = series.map((s) => s.id);

  const [{ data: visitRows }, { data: entryRows }] = seriesIds.length
    ? await Promise.all([
        supabase.from("playground_visits").select("*").in("series_id", seriesIds).order("visit_no"),
        supabase.from("playground_entries").select("visit_id, saved_at").in("series_id", seriesIds),
      ])
    : [{ data: [] }, { data: [] }];

  const firstEntry = new Map<string, string>();
  for (const e of entryRows ?? []) {
    const cur = firstEntry.get(e.visit_id);
    if (!cur || e.saved_at < cur) firstEntry.set(e.visit_id, e.saved_at);
  }
  const visits = (visitRows ?? []).map((v) => ({
    id: v.id,
    seriesId: v.series_id,
    visitNo: v.visit_no,
    scheduledStart: v.scheduled_start,
    durationMin: v.duration_min,
    arrivedAt: v.arrived_at,
    leftAt: v.left_at,
    cancelledAt: v.cancelled_at,
    firstEntryAt: firstEntry.get(v.id) ?? null,
  }));

  const patientName = (s: (typeof series)[number]) => {
    const p = Array.isArray(s.patients) ? s.patients[0] : s.patients;
    return p?.full_name ?? "Criança";
  };

  const queue = buildSupervisorQueue({
    series: series.map((s) => ({
      id: s.id,
      status: s.status as "rascunho" | "liberada" | "concluida",
      patientName: patientName(s),
      locationName: locationName.get(s.location_id) ?? "",
    })),
    visits,
    now,
    timeZone: CLINIC_TIMEZONE,
  });

  const kpi = computeOnTimeKpi(
    (slaRows ?? []).flatMap((r) => (r.month ? [{ month: r.month, onTime: !!r.on_time }] : [])),
    now,
    CLINIC_TIMEZONE,
  );

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-1">
              Avaliação paralela
            </h6>
            <h1 className="m-0">Playground</h1>
          </div>
          <NewSeriesDialog
            patients={(patientRows ?? []).map((p) => ({ id: p.id, full_name: p.full_name }))}
            locations={locations}
            protocolConfig={protocolConfig}
          />
        </div>

        {/* KPI compacto: o comparativo é uma linha dentro do próprio indicador (regra 1 e 5). */}
        <div className="rounded-xl border px-5 py-3 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
          <span className="text-sm font-semibold text-ink-faint">Feitas no prazo (mês): </span>
          {kpi.current.total === 0 ? (
            <span className="text-sm">sem visitas no mês</span>
          ) : (
            <span className="tabular-figure text-lg font-bold">
              {kpi.current.onTime}/{kpi.current.total} ({kpi.current.pct}%)
            </span>
          )}
          <span className="ml-3 text-xs text-ink-faint">
            {kpi.deltaPp === null
              ? "vs. mês anterior: sem dados para comparar"
              : `${kpi.deltaPp >= 0 ? "▲" : "▼"} ${Math.abs(kpi.deltaPp)} p.p. vs. mês anterior`}
          </span>
        </div>

        {gridUnits.length > 0 && (
          <PlaygroundGrid
            day={selectedDay}
            dayLabel={shortDate(selectedDay)}
            prevDay={addCalendarDays(selectedDay, -1)}
            nextDay={addCalendarDays(selectedDay, 1)}
            isToday={selectedDay === today}
            units={gridUnits}
            visits={gridVisits}
            patients={(patientRows ?? []).map((p) => ({ id: p.id, full_name: p.full_name }))}
            locations={locations}
            protocolConfig={protocolConfig}
          />
        )}

        <details
          className="rounded-xl border p-6 shadow-sm"
          style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}
        >
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-base font-semibold">
            <span>Precisa de ação agora ({queue.length})</span>
            {queue.length > 0 && (
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                style={{ background: "color-mix(in srgb, var(--status-falta) 14%, transparent)", color: "var(--status-falta)" }}
              >
                {queue.length} pendente{queue.length === 1 ? "" : "s"}
              </span>
            )}
          </summary>
          <div className="mt-4">
            {queue.length === 0 ? (
              <p className="text-sm text-ink-faint">Nada pendente. As avaliações do playground estão em dia.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y p-0" style={{ borderColor: "var(--color-neutral-200)" }}>
                {queue.map((item) => {
                  const text = KIND_TEXT[item.kind];
                  return (
                    <li key={item.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold">
                          <span style={{ color: text.tone }}>{text.title}</span> · {item.patientName}
                          {item.locationName ? <span className="font-normal text-ink-faint"> · {item.locationName}</span> : null}
                        </div>
                        <div className="text-xs text-ink-faint">{text.hint(item)}</div>
                      </div>
                      <QueueRowAction action={text.action} seriesId={item.seriesId} visitId={item.visitId} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </details>

        <section className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="m-0">Avaliações realizadas no Playground</h3>
            <span className="text-xs text-ink-faint">
              {allAssessments.length} avaliação{allAssessments.length === 1 ? "" : "ões"} · clique na criança para ver o VB-MAPP
            </span>
          </div>
          <PlaygroundAssessmentIndexList
            rows={assessmentRows}
            query={q ?? ""}
            totalCount={allAssessments.length}
            hrefPrefix="/supervisao/playground"
          />
        </section>

        <details
          className="rounded-xl border p-6 shadow-sm"
          style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}
          open={locations.length === 0 || locations.some((l) => !findPlaygroundUnit(l.pos_unit_id))}
        >
          <summary className="cursor-pointer text-base font-semibold">Locais do playground ({locations.length})</summary>
          <div className="mt-4">
            <LocationsPanel locations={locations} />
          </div>
        </details>
      </PageContainer>
    </main>
  );
}
