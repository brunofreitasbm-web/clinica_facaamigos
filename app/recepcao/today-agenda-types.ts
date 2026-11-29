export type TodaySession = {
  id: string;
  patientId: string;
  therapistId: string;
  roomId: string;
  appointmentTypeId: string | null;
  patientName: string;
  discipline: string;
  therapistName: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  status: string;
  checkinAt: string | null;
  attendanceStartedAt: string | null;
  checkoutAt: string | null;
  /** true quando status/checkout foram definidos por auto_resolve_appointments (pg_cron), não por um clique. */
  autoMarked: boolean;
  /** Sessão `realizada` sem session_notes assinada ainda — ver session_note_pending (RPC). */
  pendingNote: boolean;
  authorizationId: string | null;
  isProvisional: boolean;
  isEvaluation: boolean;
  insurerName?: string | null;
  badgeColor?: string | null;
};

export type GuardianContact = {
  fullName: string;
  phone: string;
  relationship: string | null;
  isEmergencyContact: boolean;
};

export type GuiaModalPatient = { id: string; name: string; appointmentId?: string };
