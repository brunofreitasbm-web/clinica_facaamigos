export type ThreadMessage = {
  patient_id: string;
  body: string | null;
  sent_at: string | null;
  direction: string;
  read_at: string | null;
  patients: { full_name: string } | { full_name: string }[] | null;
};

export type FamilyThread = {
  patientId: string;
  patientName: string;
  lastBody: string;
  lastAt: string | null;
  unread: number;
};

/** Agrupa mensagens do portal por criança: não respondidas primeiro, depois a mais recente. */
export function groupFamilyThreads(rows: ThreadMessage[]): FamilyThread[] {
  const byPatient = new Map<string, FamilyThread>();
  for (const m of rows) {
    const patient = Array.isArray(m.patients) ? m.patients[0] : m.patients;
    const t = byPatient.get(m.patient_id) ?? {
      patientId: m.patient_id,
      patientName: patient?.full_name ?? "—",
      lastBody: "",
      lastAt: null,
      unread: 0,
    };
    if (m.direction === "inbound" && !m.read_at) t.unread += 1;
    if (m.sent_at && (!t.lastAt || m.sent_at > t.lastAt)) {
      t.lastAt = m.sent_at;
      t.lastBody = m.body ?? "";
    }
    byPatient.set(m.patient_id, t);
  }
  return [...byPatient.values()].sort(
    (a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.lastAt ?? "").localeCompare(a.lastAt ?? ""),
  );
}
