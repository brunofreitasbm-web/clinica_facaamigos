"use client";

import { useState, useTransition } from "react";
import { CalendarCheck, CheckCircle2 } from "lucide-react";
import { confirmFamilyAppointment } from "./actions";
import { RequestReschedule } from "./request-reschedule";

export type FamilyMeetingItem = {
  id: string;
  startsAtLabel: string;
  kindLabel: string;
  professionalName: string | null;
  status: string;
};

export function UpcomingMeetingsCard({ meetings }: { meetings: FamilyMeetingItem[] }) {
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});
  const [errorById, setErrorById] = useState<Record<string, string | null>>({});
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  if (meetings.length === 0) return null;

  return (
    <section id="reunioes" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          Reuniões e Devolutivas
        </h6>
        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-ink-faint">
          {meetings.length} marcada{meetings.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="flex flex-col gap-2.5">
        {meetings.map((m) => {
          const isConfirmed = m.status === "confirmada" || Boolean(confirmedIds[m.id]);
          const isPending = pendingId === m.id;
          const label = `${m.startsAtLabel} · ${m.kindLabel}${m.professionalName ? ` (${m.professionalName})` : ""}`;

          return (
            <div key={m.id} className="card flex flex-col gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
                    {m.kindLabel}
                  </span>
                  <span className="block text-sm font-bold text-ink">{m.startsAtLabel}</span>
                  {m.professionalName && (
                    <span className="block text-xs text-ink-soft">Com {m.professionalName}</span>
                  )}
                </div>

                {isConfirmed ? (
                  <span className="tag-status st-realizada inline-flex items-center gap-1 text-xs">
                    <CheckCircle2 size={12} aria-hidden /> Presença confirmada
                  </span>
                ) : (
                  <span className="tag-status st-agendada text-xs">Aguardando confirmação</span>
                )}
              </div>

              {errorById[m.id] && (
                <p role="alert" className="m-0 text-xs" style={{ color: "var(--status-falta)" }}>
                  {errorById[m.id]}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!isConfirmed && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                    disabled={isPending}
                    onClick={() => {
                      setErrorById((prev) => ({ ...prev, [m.id]: null }));
                      setPendingId(m.id);
                      startTransition(async () => {
                        const res = await confirmFamilyAppointment(m.id);
                        setPendingId(null);
                        if (!res.success) {
                          setErrorById((prev) => ({ ...prev, [m.id]: res.error }));
                          return;
                        }
                        setConfirmedIds((prev) => ({ ...prev, [m.id]: true }));
                      });
                    }}
                  >
                    <CalendarCheck size={14} aria-hidden />
                    {isPending ? "Confirmando…" : "Confirmar presença"}
                  </button>
                )}
                <RequestReschedule appointmentId={m.id} sessionLabel={label} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
