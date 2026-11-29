import Link from "next/link";
import { previousCalendarDay, nextCalendarDay } from "@/lib/timezone";
import { isAuthorizationQueueItem } from "@/lib/reception-queue";
import { ExpiringGuidesCard } from "./expiring-guides-card";
import { NovaSessaoDialog } from "./nova-sessao-dialog";
import { TodayAgendaList } from "./today-agenda-list";
import { MiniCalendarPicker } from "./mini-calendar-picker";
import { AnamnesisPendingBadge } from "@/components/anamnesis-pending-badge";
import { InteressadoRapidoDialog } from "./interessado-rapido-dialog";
import { PrecisaDeVoce } from "./precisa-de-voce";
import { loadReceptionHome } from "./home-data";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const dynamic = "force-dynamic";

const WEEKDAY_PT: Record<string, string> = {
  Sunday: "Domingo",
  Monday: "Segunda",
  Tuesday: "Terça",
  Wednesday: "Quarta",
  Thursday: "Quinta",
  Friday: "Sexta",
  Saturday: "Sábado",
};
const MONTH_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function fmtDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const weekdayEn = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  return `${WEEKDAY_PT[weekdayEn] ?? weekdayEn}, ${d} ${MONTH_PT[m - 1]} ${y}`;
}

export default async function RecepcaoPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date } = await searchParams;
  const {
    day,
    today,
    rooms,
    patients,
    therapists,
    appointmentTypes,
    abaClasses,
    sessions,
    guardiansByPatient,
    guidesByPatient,
    expiringRows,
    abaBalanceByPatient,
    otherPendingItems,
    novasFamiliasCount,
    chegadasPendingCount,
    roomsNow,
    log,
  } = await loadReceptionHome(date);

  return (
    <div className="flex flex-1 flex-col">
      <nav
        aria-label="Navegação de datas da agenda"
        className="flex items-center justify-end px-6 py-2.5 sm:px-10 text-[13px] border-b border-teal-900/10 shadow-2xs"
        style={{ background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}
      >
        <div className="mx-auto flex w-full max-w-[1920px] items-center justify-end gap-2 sm:gap-3">
          <Link
            href="/recepcao"
            className={`inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              day === today
                ? "bg-teal-700 text-white shadow-2xs"
                : "border border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white hover:text-slate-900"
            }`}
          >
            Hoje
          </Link>

          <Link
            href={`/recepcao?date=${previousCalendarDay(day)}`}
            aria-label="Dia anterior"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-700 shadow-2xs no-underline transition-all hover:bg-white hover:text-slate-900 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            title="Ir para o dia anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>

          <span className="px-2 py-1 font-semibold text-slate-800 text-sm tracking-tight select-none">
            {fmtDateLabel(day)}
          </span>

          <Link
            href={`/recepcao?date=${nextCalendarDay(day)}`}
            aria-label="Próximo dia"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-700 shadow-2xs no-underline transition-all hover:bg-white hover:text-slate-900 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            title="Ir para o próximo dia"
          >
            <ChevronRight className="h-4 w-4" />
          </Link>

          <MiniCalendarPicker selectedDate={day} basePath="/recepcao" />
        </div>
      </nav>

      <main className="mx-auto grid w-full max-w-[1920px] grid-cols-1 gap-8 px-8 pb-8 pt-5 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px] 2xl:grid-cols-[1fr_440px]">
        <section>
          <div className="mb-7 flex flex-wrap items-end justify-between gap-3.5">
            <div>
              <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-1.5">
                {day === today ? "Hoje" : fmtDateLabel(day)} · {sessions.length} sessões
              </h6>
              <h1 className="m-0">Agenda do dia</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <NovaSessaoDialog
                patients={patients ?? []}
                therapists={therapists ?? []}
                rooms={rooms ?? []}
                appointmentTypes={appointmentTypes}
                guidesByPatient={guidesByPatient}
                defaultDate={day}
                abaClasses={abaClasses}
                abaBalanceByPatient={abaBalanceByPatient}
              />
              <InteressadoRapidoDialog />
            </div>
          </div>

          <PrecisaDeVoce
            counts={{
              chegadas: chegadasPendingCount ?? 0,
              familias: novasFamiliasCount,
              guias: expiringRows.length,
              pendencias: otherPendingItems.filter((i) => !isAuthorizationQueueItem(i)).length,
            }}
          />
          <AnamnesisPendingBadge />

          <TodayAgendaList
            sessions={sessions}
            rooms={rooms ?? []}
            appointmentTypes={appointmentTypes}
            guardiansByPatient={guardiansByPatient}
          />
        </section>

        <aside className="flex flex-col gap-6 pt-2">
          <ExpiringGuidesCard rows={expiringRows} />

          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3.5 flex items-center justify-between">
              <h6 className="text-xs font-bold uppercase tracking-wide text-slate-700">Outras pendências</h6>
              {otherPendingItems.length > 0 && (
                <Link
                  href="/recepcao/pacientes?filtro=pendencias"
                  className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                >
                  ver todas ({otherPendingItems.length})
                </Link>
              )}
            </div>
            <div className="flex flex-col gap-3">
              {otherPendingItems.length === 0 && (
                <p className="text-xs text-slate-500 italic">Nenhuma outra pendência no momento.</p>
              )}
              {otherPendingItems.slice(0, 5).map((item) => {
                const content = (
                  <div className="border-b border-slate-100 pb-2 last:border-0 hover:bg-slate-50/50 p-1 rounded transition-colors">
                    <div className="text-sm font-semibold text-slate-800">
                      {item.patientName}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {item.categoryLabel} · {item.detail}
                    </div>
                  </div>
                );
                return item.patientId ? (
                  <Link key={item.id} href={item.href} className="no-underline">
                    {content}
                  </Link>
                ) : (
                  <div key={item.id}>{content}</div>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <h6 className="mb-3.5 text-xs font-bold uppercase tracking-wide text-slate-700">
              Salas agora
            </h6>
            <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-2">
              {roomsNow.map((r) => {
                const isLivre = r.who === "Livre";
                return (
                  <div
                    key={r.id}
                    className="flex flex-col gap-1.5 rounded-md border border-slate-200 bg-slate-50/60 p-2.5"
                  >
                    <span className="text-xs font-semibold text-slate-700 truncate">
                      {r.name}
                    </span>
                    {isLivre ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 w-max">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Livre
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 w-max max-w-full truncate" title={r.who}>
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
                        <span className="truncate">{r.who}</span>
                      </span>
                    )}
                  </div>
                );
              })}
              {roomsNow.length === 0 && <p className="text-xs text-slate-500 italic">Nenhuma sala cadastrada.</p>}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <h6 className="mb-3.5 text-xs font-bold uppercase tracking-wide text-slate-700">
              Rastro do dia
            </h6>
            <div className="flex flex-col gap-2.5 text-xs text-slate-700 max-h-56 overflow-y-auto pr-1">
              {log.length === 0 && <p className="text-xs text-slate-500 italic">Nenhuma atividade registrada ainda hoje.</p>}
              {log.map((l, i) => (
                <div key={i} className="grid gap-2 border-b border-slate-100 pb-1.5 last:border-0" style={{ gridTemplateColumns: "42px 1fr" }}>
                  <span className="font-medium text-slate-500">{l.t}</span>
                  <span className="text-slate-800 font-medium">{l.msg}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
