import { test } from "node:test";
import assert from "node:assert/strict";
import { registrationGaps } from "../lib/patient-registration-gaps-pure.ts";

const full = {
  birthDate: "2020-01-01",
  phone: "91999990000",
  email: "a@b.com",
  addressCep: "66000000",
  addressLogradouro: "Rua A",
  addressNumero: "10",
  addressBairro: "Centro",
  addressCidade: "Belém",
  addressUf: "PA",
  cid: "F84",
  complaint: "Atraso de fala",
  supportLevel: "1",
  comorbidities: "Nenhuma",
  medication: "Nenhuma",
  allergies: "Nenhuma",
  hasPlan: true,
  hasEmergencyContact: true,
};

test("cadastro completo não tem pendência", () => {
  assert.equal(registrationGaps(full).size, 0);
});

test("campos vazios ou só com espaços viram pendência", () => {
  const gaps = registrationGaps({ ...full, email: "  ", cid: null, addressNumero: "", hasPlan: false });
  assert.deepEqual([...gaps].sort(), ["address", "cid", "email", "plan"]);
});

test("sem contato de emergência é pendência", () => {
  assert.deepEqual([...registrationGaps({ ...full, hasEmergencyContact: false })], ["emergency"]);
});
