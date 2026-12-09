import { test } from "node:test";
import assert from "node:assert/strict";
import { intakeRows } from "../lib/autorizacoes/intake-pure.ts";
import type { FilaItem } from "../lib/fila/fila-model-pure.ts";

function fila(p: Partial<FilaItem> & { id: string; stepKind: string }): FilaItem {
  return {
    kind: "draft",
    patientId: null,
    draftId: `d-${p.id}`,
    memberDraftIds: [],
    child: `Criança ${p.id}`,
    guardian: "Mãe",
    plan: "IASEP",
    phone: "91999999999",
    createdAt: "2026-12-01T10:00:00Z",
    group: "agir",
    step: { kind: p.stepKind, listText: `passo ${p.stepKind}`, title: "", description: "", primaryLabel: null },
    askKeys: [],
    remindKeys: [],
    returned: null,
    authorization: "pendente",
    schedulingEnabledAt: null,
    missingCount: 0,
    assignedToId: null,
    assignedToName: null,
    overdue: false,
    postponed: false,
    planOutcome: null,
    planOutcomeAt: null,
    moreDocsKeys: [],
    searchText: "",
    ...p,
  } as FilaItem;
}

test("intakeRows: só contatos do plano do robô na etapa da guia, enviar primeiro", () => {
  const rows = intakeRows([
    fila({ id: "a", stepKind: "wait_plan", createdAt: "2026-11-01T00:00:00Z" }),
    fila({ id: "b", stepKind: "send_guide" }),
    fila({ id: "c", stepKind: "ask_documents" }),
    fila({ id: "d", stepKind: "send_guide", plan: "Unimed" }),
    fila({ id: "e", stepKind: "patient_register_guide", kind: "patient" }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.stepKind]),
    [
      ["b", "send_guide"],
      ["a", "wait_plan"],
    ],
  );
});
