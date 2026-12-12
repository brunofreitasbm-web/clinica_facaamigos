import { test } from "node:test";
import assert from "node:assert/strict";
import { playgroundVisitRecords } from "../lib/playground/visit-records-pure.ts";

const item = (code: string, visitNo: number) => ({
  code, description: code, score: 1, scoreLabel: "Sim", authorName: "A", authorSpecialty: null, visitNo, revisions: 0,
});

test("agrupa itens e evoluções por visita, ignora visita sem registro, mais recente primeiro", () => {
  const series = [
    {
      id: "s1", status: "liberada", protocols: [], totalVisits: 3, locationName: "Sala", concludedAt: null, concludedByName: null,
      visits: [
        { visitNo: 1, scheduledStart: "2026-01-01T10:00:00Z", status: "registrada_no_prazo", entryCount: 2, authors: ["A"] },
        { visitNo: 2, scheduledStart: "2026-01-08T10:00:00Z", status: "futura", entryCount: 0, authors: [] },
        { visitNo: 3, scheduledStart: "2026-01-15T10:00:00Z", status: "registrada_no_prazo", entryCount: 1, authors: ["A"] },
      ],
      domains: [{ domain: "Social", area: "Social", protocol: "P", items: [item("a", 1), item("b", 3)] }],
      evolutions: [{ visitNo: 1, text: "ok", authorName: "A", authorSpecialty: null, savedAt: "2026-01-01T11:00:00Z" }],
    },
  ] as never;
  const r = playgroundVisitRecords(series);
  assert.deepEqual(r.map((x) => x.visitNo), [3, 1]);
  assert.equal(r[1].groups[0].items[0].code, "a");
  assert.equal(r[1].evolutions.length, 1);
  assert.equal(r[0].evolutions.length, 0);
});
