"use client";

import { useMemo, useState, useTransition } from "react";
import { GuiaQuickActionModal } from "./guia-quick-action-modal";
import { useDebounce } from "./use-debounce";
import type { GuardianContact, GuiaModalPatient, TodaySession } from "./today-agenda-types";
import {
  buildDisciplineOptions,
  buildTherapistOptions,
  countByFilter,
  filterSessions,
  groupByTherapist,
  type AdvancedSelection,
  type FilterKey,
  type GroupMode,
} from "./today-agenda-filters";
import { TodayAgendaToolbar } from "./today-agenda-toolbar";
import { TodayAgendaAdvancedFilters } from "./today-agenda-advanced-filters";
import { TodayAgendaLoading, TodayAgendaNoMatches, TodayAgendaNoSessions } from "./today-agenda-empty";
import { RoomGrid } from "./today-agenda-room-grid";
import { SessionRow } from "./today-agenda-session-row";
import { SelectedSessionPanel, TherapistGroup } from "./today-agenda-groups";

export type { TodaySession, GuardianContact } from "./today-agenda-types";

const EMPTY_SELECTION = (): AdvancedSelection => ({
  therapistIds: new Set(),
  disciplines: new Set(),
  guiaStatus: new Set(),
  turnos: new Set(),
});

export function TodayAgendaList({
  sessions,
  rooms,
  guardiansByPatient,
}: {
  sessions: TodaySession[];
  rooms: { id: string; name: string }[];
  appointmentTypes: { id: string; name: string; durationMinutes: number }[];
  guardiansByPatient: Record<string, GuardianContact[]>;
}) {
  const [filter, setFilter] = useState<FilterKey>("todas");
  const [searchRaw, setSearchRaw] = useState("");
  const search = useDebounce(searchRaw, 300);
  const [groupMode, setGroupMode] = useState<GroupMode>("lista");
  const [selectedRoomSessionId, setSelectedRoomSessionId] = useState<string | null>(null);

  const [showGuiaModal, setShowGuiaModal] = useState(false);
  const [modalPatient, setModalPatient] = useState<GuiaModalPatient | null>(null);

  const [selection, setSelection] = useState<AdvancedSelection>(EMPTY_SELECTION);
  const [isPending, startTransition] = useTransition();

  const therapistOptions = useMemo(() => buildTherapistOptions(sessions), [sessions]);
  const disciplineOptions = useMemo(() => buildDisciplineOptions(sessions), [sessions]);
  const counts = useMemo(() => countByFilter(sessions), [sessions]);
  const filtered = useMemo(
    () => filterSessions(sessions, filter, search, selection, guardiansByPatient),
    [sessions, filter, search, selection, guardiansByPatient],
  );
  const grouped = useMemo(() => (groupMode === "profissional" ? groupByTherapist(filtered) : null), [filtered, groupMode]);

  const filters: { key: FilterKey; label: string; count: number }[] = [
    { key: "todas", label: "Todas", count: counts.todas },
    { key: "aConfirmar", label: "A confirmar", count: counts.aConfirmar },
    { key: "emAtendimento", label: "Em atendimento", count: counts.emAtendimento },
    { key: "faltas", label: "Faltas", count: counts.faltas },
  ];

  const clearAllFilters = () => {
    startTransition(() => {
      setFilter("todas");
      setSearchRaw("");
      setSelection(EMPTY_SELECTION());
    });
  };

  const activeFilterCount =
    selection.therapistIds.size + selection.disciplines.size + selection.guiaStatus.size + selection.turnos.size;
  const hasActiveFilters = filter !== "todas" || searchRaw.trim() !== "" || activeFilterCount > 0;

  const selectedRoomSession = selectedRoomSessionId
    ? (filtered.find((s) => s.id === selectedRoomSessionId) ?? null)
    : null;

  const rowHandlers = { setModalPatient, setShowGuiaModal };

  return (
    <div className="flex flex-col gap-4">
      <TodayAgendaToolbar
        filters={filters}
        filter={filter}
        onFilterChange={(key) => startTransition(() => setFilter(key))}
        searchRaw={searchRaw}
        onSearchChange={setSearchRaw}
        groupMode={groupMode}
        onGroupModeChange={(mode) => startTransition(() => setGroupMode(mode))}
      />

      <TodayAgendaAdvancedFilters
        selection={selection}
        onChange={(patch) => setSelection((prev) => ({ ...prev, ...patch }))}
        therapistOptions={therapistOptions}
        disciplineOptions={disciplineOptions}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
      />

      <div className="flex flex-col gap-4">
        {isPending ? (
          <TodayAgendaLoading />
        ) : filtered.length === 0 ? (
          hasActiveFilters ? <TodayAgendaNoMatches onClear={clearAllFilters} /> : <TodayAgendaNoSessions />
        ) : null}

        {groupMode === "lista" &&
          filtered.map((session) => <SessionRow key={session.id} session={session} {...rowHandlers} />)}

        {groupMode === "profissional" &&
          grouped?.map((group) => <TherapistGroup key={group.therapistName} group={group} {...rowHandlers} />)}

        {groupMode === "sala" && <RoomGrid rooms={rooms} sessions={filtered} onSelect={setSelectedRoomSessionId} />}

        {modalPatient && (
          <GuiaQuickActionModal
            isOpen={showGuiaModal}
            onClose={() => {
              setShowGuiaModal(false);
              setModalPatient(null);
            }}
            patientId={modalPatient.id}
            patientName={modalPatient.name}
            appointmentId={modalPatient.appointmentId}
          />
        )}

        {selectedRoomSession && (
          <SelectedSessionPanel
            session={selectedRoomSession}
            onClose={() => setSelectedRoomSessionId(null)}
            {...rowHandlers}
          />
        )}
      </div>
    </div>
  );
}
