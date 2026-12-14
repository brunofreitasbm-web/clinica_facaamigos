// A Agenda Geral da Supervisão mostra também as visitas em ambiente naturalístico,
// com o local de cada atendimento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("app/supervisao/page.tsx", "utf8");
const grade = readFileSync("app/supervisao/grade-panel.tsx", "utf8");
const header = readFileSync("components/supervisao-header.tsx", "utf8");

test("a página carrega visitas naturalísticas e locais cadastrados", () => {
  assert.match(page, /from\("playground_visits"\)/);
  assert.match(page, /from\("playground_locations"\)/);
  assert.match(page, /naturalistic: true/);
});

test("a grade mostra o local em cada chip e não permuta visita naturalística", () => {
  assert.match(grade, /\{appt\.place\}/);
  assert.match(grade, /!appt\.naturalistic && isBookedAppointmentStatus/);
});

test("o botão do cabeçalho se chama Agenda Geral", () => {
  assert.match(header, /Agenda Geral\s*<\/button>/);
});

test("a Agenda Geral navega entre semanas por ?semana=", () => {
  assert.match(page, /semana/);
  assert.match(grade, /\/supervisao\?semana=/);
});
