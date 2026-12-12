const NOTE_SLA_MS = 24 * 3_600_000;

type NoteRow = { appointment_id: string; created_at_server: string };

export function addEarliestNotes(target: Map<string, string>, notes: NoteRow[]) {
  for (const n of notes) {
    const existing = target.get(n.appointment_id);
    if (!existing || new Date(n.created_at_server) < new Date(existing)) {
      target.set(n.appointment_id, n.created_at_server);
    }
  }
}

export function isNoteWithinSla(noteAt: string | undefined, sessionEndsAt: string) {
  return Boolean(noteAt) && new Date(noteAt as string).getTime() <= new Date(sessionEndsAt).getTime() + NOTE_SLA_MS;
}
