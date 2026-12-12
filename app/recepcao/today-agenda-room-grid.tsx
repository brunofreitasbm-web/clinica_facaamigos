import { CLINIC_TIMEZONE } from "@/lib/constants";
import { civilTimeInTimeZone } from "@/lib/timezone";
import { PatientFormattedDisplay, PatientStatusBadge } from "@/components/patient-formatted-display";
import type { TodaySession } from "./today-agenda-types";
import { statusDisplay, uiStateOf } from "./today-agenda-format";

const GRID_HOURS = Array.from({ length: 12 }, (_, i) => 8 + i); // 08h–19h
const GRID_MINUTES = [0, 30];

function RoomSlotCard({ session: s, onSelect }: { session: TodaySession; onSelect: (id: string) => void }) {
  const display = statusDisplay(s);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(s.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect(s.id);
        }
      }}
      className="mb-1.5 cursor-pointer w-full rounded-md border border-paper-line/80 bg-paper/90 p-1.5 text-left text-[11px] last:mb-0 hover:border-chart hover:shadow-xs transition-all"
    >
      <PatientFormattedDisplay
        name={s.patientName}
        patientId={s.patientId}
        healthPlanName={s.insurerName}
        healthPlanColor={s.badgeColor}
        isEvaluation={s.isEvaluation}
        subtitle={s.therapistName}
        showAvatar={false}
        size="sm"
      />
      <div className="mt-1">
        <PatientStatusBadge status={uiStateOf(s) !== "aguardando" ? uiStateOf(s) : s.status} customLabel={display.label} size="sm" />
      </div>
    </div>
  );
}

export function RoomGrid({
  rooms,
  sessions,
  onSelect,
}: {
  rooms: { id: string; name: string }[];
  sessions: TodaySession[];
  onSelect: (id: string) => void;
}) {
  if (rooms.length === 0) {
    return <p className="text-sm text-ink-faint">Nenhuma sala cadastrada.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-md border border-paper-line-strong bg-paper/60">
      <div className="grid min-w-[600px]" style={{ gridTemplateColumns: `72px repeat(${rooms.length}, 1fr)` }}>
        <div className="border-b border-r border-paper-line-strong" />
        {rooms.map((room) => (
          <div
            key={room.id}
            className="border-b border-r border-paper-line-strong px-2 py-2 text-xs font-medium uppercase tracking-wide text-ink-soft last:border-r-0"
          >
            {room.name}
          </div>
        ))}
        {GRID_HOURS.map((hour) =>
          GRID_MINUTES.map((minute) => {
            const slotLabel = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
            return (
              <div key={slotLabel} className="contents">
                <div className="border-b border-r border-paper-line-strong px-2 py-2 font-mono text-[11px] text-ink-faint">
                  {slotLabel}
                </div>
                {rooms.map((room) => {
                  const matches = sessions.filter(
                    (s) => s.roomId === room.id && civilTimeInTimeZone(s.startsAt, CLINIC_TIMEZONE) === slotLabel,
                  );
                  return (
                    <div key={room.id} className="min-h-12 border-b border-r border-paper-line-strong p-1 last:border-r-0">
                      {matches.map((s) => (
                        <RoomSlotCard key={s.id} session={s} onSelect={onSelect} />
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          }),
        )}
      </div>
    </div>
  );
}
