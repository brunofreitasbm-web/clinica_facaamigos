import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergePills,
  pillForQueueCategory,
  pillsFromLeadPendencies,
  registrationPills,
} from "../lib/patient-pills-pure.ts";

const keys = (pills: { key: string }[]) => pills.map((p) => p.key);

test("convênio sem documentos nem e-mail: RG, laudo, carteirinha e e-mail", () => {
  const pills = registrationPills({ docCategories: [], guardianEmails: [null, ""], insurancePrivateFlags: [false] });
  assert.deepEqual(keys(pills), ["rg", "laudo", "pedido_medico", "carteirinha", "email"]);
});

test("particular não cobra laudo nem carteirinha", () => {
  const pills = registrationPills({ docCategories: [], guardianEmails: ["a@b.com"], insurancePrivateFlags: [true] });
  assert.deepEqual(keys(pills), ["rg"]);
});

test("sem convênio cadastrado: não cobra laudo nem carteirinha", () => {
  const pills = registrationPills({ docCategories: ["documento_identidade"], guardianEmails: ["a@b.com"], insurancePrivateFlags: [] });
  assert.deepEqual(keys(pills), []);
});

test("pedido médico não substitui o laudo", () => {
  const pills = registrationPills({
    docCategories: ["documento_identidade", "pedido_medico", "carteirinha"],
    guardianEmails: ["a@b.com"],
    insurancePrivateFlags: [false],
  });
  assert.deepEqual(keys(pills), ["laudo"]);
});

test("contato pendente: só faltando vira pílula, e só as de cadastro", () => {
  const pills = pillsFromLeadPendencies([
    { key: "doc_responsavel", state: "faltando" },
    { key: "laudo", state: "aviso" },
    { key: "carteirinha", state: "analisando" },
    { key: "email", state: "faltando" },
    { key: "cpf", state: "faltando" },
  ]);
  assert.deepEqual(keys(pills), ["rg", "email"]);
});

test("categorias da fila: só as da recepção com paciente têm pílula", () => {
  assert.equal(pillForQueueCategory("falta_sem_motivo")?.tone, "urgent");
  assert.equal(pillForQueueCategory("remarcacao_solicitada")?.tone, "progress");
  for (const c of ["evolucao_atrasada", "chegada_nao_confirmada", "cadastro_incompleto", "interessado_sem_retorno"]) {
    assert.equal(pillForQueueCategory(c), null, c);
  }
});

test("mergePills tira repetidas e ordena urgente, falta, andamento", () => {
  const rg = registrationPills({ docCategories: [], guardianEmails: ["x@y.z"], insurancePrivateFlags: [true] });
  const merged = mergePills(
    [pillForQueueCategory("renovacao_solicitada")!],
    rg,
    [pillForQueueCategory("falta_sem_motivo")!],
    rg,
  );
  assert.deepEqual(keys(merged), ["falta_sem_motivo", "rg", "renovacao_solicitada"]);
});

test("visiblePills mostra as mais urgentes e conta o resto", async () => {
  const { visiblePills } = await import("../lib/patient-pills-pure.ts");
  const mk = (key: string) => ({ key, label: key, tone: "urgent" as const, detail: key });
  assert.deepEqual(visiblePills([]), { shown: [], extra: 0 });
  assert.deepEqual(visiblePills([mk("a")]).extra, 0);
  const r = visiblePills([mk("a"), mk("b"), mk("c"), mk("d")], 2);
  assert.deepEqual(r.shown.map((p) => p.key), ["a", "b"]);
  assert.equal(r.extra, 2);
  assert.equal(visiblePills([mk("a"), mk("b")], 0).shown.length, 1);
});
