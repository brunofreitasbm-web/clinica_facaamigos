// Invariantes de negócio (só inspecionáveis pelo fonte: a action depende de sessão e admin client) de "Ajustar cadastro > Separar irmão" (draft-adjust-actions.ts), lidas do código-fonte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/recepcao/pacientes/pendencias/draft-adjust-actions.ts", "utf8");
const split = src.slice(src.indexOf("export async function splitSiblingFromDraft"));

test("o irmão entra na Fila como lead: paciente 'interessado' e rascunho aberto 'extracted'", () => {
  assert.match(split, /status: "interessado"/);
  assert.match(split, /status: "extracted"/);
  assert.doesNotMatch(split, /status: "validated"|status: "avaliacao"|validated_at|validated_by/);
});

test("o irmão não herda guia, autorização nem agendamento do contato de origem", () => {
  assert.doesNotMatch(split, /plan_authorized|scheduling_enabled|guide_sent|authorization_waived|authorized_guide|authorization_id/);
});
