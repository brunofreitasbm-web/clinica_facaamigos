import { test } from "node:test";
import assert from "node:assert/strict";
import { groupFamilyThreads, type ThreadMessage } from "../lib/family-threads-pure.ts";

const msg = (patient_id: string, name: string, sent_at: string, direction: string, read_at: string | null = null): ThreadMessage => ({
  patient_id,
  body: `${name} ${sent_at}`,
  sent_at,
  direction,
  read_at,
  patients: { full_name: name },
});

test("agrupa por criança, não respondidas primeiro e conta pendentes", () => {
  const threads = groupFamilyThreads([
    msg("a", "Ana", "2026-01-03T10:00:00Z", "outbound"),
    msg("a", "Ana", "2026-01-02T10:00:00Z", "inbound", "2026-01-03T10:00:00Z"),
    msg("b", "Bia", "2026-01-01T10:00:00Z", "inbound"),
    msg("b", "Bia", "2026-01-01T11:00:00Z", "inbound"),
  ]);
  assert.deepEqual(threads.map((t) => [t.patientId, t.unread]), [["b", 2], ["a", 0]]);
  assert.equal(threads[1].lastBody, "Ana 2026-01-03T10:00:00Z");
});
