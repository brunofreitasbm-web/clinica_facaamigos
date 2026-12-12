import { X } from "lucide-react";
import type { GuiaModalPatient, TodaySession } from "./today-agenda-types";
import { initials } from "./today-agenda-format";
import { SessionRow } from "./today-agenda-session-row";

type RowHandlers = {
  setModalPatient: (p: GuiaModalPatient) => void;
  setShowGuiaModal: (v: boolean) => void;
};

export function TherapistGroup({
  group,
  ...handlers
}: { group: { therapistName: string; sessions: TodaySession[] } } & RowHandlers) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5 border-b border-paper-line-strong pb-1.5">
        <span
          className="grid h-7 w-7 place-items-center rounded-full text-xs font-semibold"
          style={{ background: "var(--color-accent-2)", color: "var(--color-accent)" }}
        >
          {initials(group.therapistName)}
        </span>
        <span style={{ fontFamily: "var(--font-heading)" }} className="text-sm font-semibold text-ink">
          {group.therapistName} ({group.sessions.length})
        </span>
      </div>
      {group.sessions.map((session) => (
        <SessionRow key={session.id} session={session} {...handlers} />
      ))}
    </div>
  );
}

export function SelectedSessionPanel({
  session,
  onClose,
  ...handlers
}: { session: TodaySession; onClose: () => void } & RowHandlers) {
  return (
    <div className="fixed inset-y-0 right-0 z-30 w-full max-w-md overflow-y-auto border-l border-paper-line-strong bg-paper p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">Sessão selecionada</h3>
        <button type="button" onClick={onClose} className="btn btn-icon">
          <X size={16} />
        </button>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[420px]">
          <SessionRow session={session} {...handlers} />
        </div>
      </div>
    </div>
  );
}
