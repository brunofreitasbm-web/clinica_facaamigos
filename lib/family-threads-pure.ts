export type ThreadMessage = {
  patient_id: string;
  body: string | null;
  sent_at: string | null;
  direction: string;
  read_at: string | null;
  sender_type?: string | null;
  template_key?: string | null;
  subject?: string | null;
  assigned_supervisor_id?: string | null;
  attachment_storage_path?: string | null;
  patients: { full_name: string } | { full_name: string }[] | null;
};

export type FamilyThread = {
  patientId: string;
  patientName: string;
  lastBody: string;
  lastAt: string | null;
  unread: number;
  lastSubject: string | null;
  assignedSupervisorId: string | null;
  hasAttachment: boolean;
};

/**
 * Só entram no Chat Famílias mensagens trocadas diretamente entre família e equipe
 * (sem avisos automáticos, templates ou alertas internos gravados com template_key/bot/system).
 */
export function isFamilyChatMessage(msg: {
  direction: string;
  sender_type?: string | null;
  template_key?: string | null;
}): boolean {
  if (msg.template_key != null) return false;
  if (msg.direction !== "inbound" && msg.direction !== "outbound") return false;
  if (msg.sender_type == null) return true;
  if (msg.direction === "inbound") return msg.sender_type === "user";
  return msg.sender_type === "agent";
}

/** Agrupa mensagens do portal por criança: não respondidas primeiro, depois a mais recente. */
export function groupFamilyThreads(rows: ThreadMessage[]): FamilyThread[] {
  const byPatient = new Map<string, FamilyThread>();
  for (const m of rows) {
    if (!isFamilyChatMessage(m)) continue;
    const patient = Array.isArray(m.patients) ? m.patients[0] : m.patients;
    const t = byPatient.get(m.patient_id) ?? {
      patientId: m.patient_id,
      patientName: patient?.full_name ?? "—",
      lastBody: "",
      lastAt: null,
      unread: 0,
      lastSubject: null,
      assignedSupervisorId: null,
      hasAttachment: false,
    };
    if (m.direction === "inbound" && !m.read_at) t.unread += 1;
    if (m.assigned_supervisor_id && !t.assignedSupervisorId) {
      t.assignedSupervisorId = m.assigned_supervisor_id;
    }
    if (m.sent_at && (!t.lastAt || m.sent_at > t.lastAt)) {
      t.lastAt = m.sent_at;
      t.lastBody = m.body ?? (m.attachment_storage_path ? "[Anexo]" : "");
      if (m.subject) t.lastSubject = m.subject;
      t.hasAttachment = Boolean(m.attachment_storage_path);
    } else if (!t.lastSubject && m.subject) {
      t.lastSubject = m.subject;
    }
    byPatient.set(m.patient_id, t);
  }
  return [...byPatient.values()].sort(
    (a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.lastAt ?? "").localeCompare(a.lastAt ?? ""),
  );
}
