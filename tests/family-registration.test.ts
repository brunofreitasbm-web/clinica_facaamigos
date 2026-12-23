import { test } from "node:test";
import assert from "node:assert/strict";
import {
  familyGaps,
  familyMark,
  groupFamilies,
  parseFamilyRegistration,
  realEmail,
  NO_VALUE,
} from "../lib/family-registration-pure.ts";

const full = {
  email: "mae@exemplo.com",
  cpf: "52998224725",
  rg: "123",
  addressCep: "66060147",
  addressLogradouro: "Rua A",
  addressNumero: "1",
  addressBairro: "B",
  addressCidade: "Belém",
  addressUf: "PA",
  medication: NO_VALUE,
  allergies: NO_VALUE,
  comorbidities: NO_VALUE,
};

test("familyGaps: completo não tem pendência; 'Não tem' conta como preenchido", () => {
  assert.deepEqual(familyGaps(full), []);
});

test("familyGaps: só itens que a família preenche", () => {
  assert.deepEqual(familyGaps({}), ["email", "address", "medication", "allergies", "comorbidities", "cpf", "rg"]);
});

test("familyGaps: e-mail sintético de acesso é pendência", () => {
  assert.deepEqual(familyGaps({ ...full, email: "responsavel_91999999999@familia.clinica.local" }), ["email"]);
  assert.equal(realEmail("responsavel_1@familia.clinica.local"), null);
  assert.equal(realEmail(" mae@exemplo.com "), "mae@exemplo.com");
});

test("parseFamilyRegistration: ignora vazios e campos proibidos", () => {
  const r = parseFamilyRegistration({
    email: " MAE@Exemplo.com ",
    address_cep: "66060-147",
    address_uf: "pa",
    medication: "",
    allergies_none: "on",
    cid: "F84",
    phone: "91",
    full_name: "x",
  });
  assert.deepEqual(r, {
    ok: true,
    data: { email: "mae@exemplo.com", address_cep: "66060147", address_uf: "PA", allergies: NO_VALUE },
  });
});

test("parseFamilyRegistration: erros por campo, com o que fazer", () => {
  const r = parseFamilyRegistration({ email: "x", cpf: "11111111111", address_uf: "Pará", address_cep: "123" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["address_cep", "address_uf", "cpf", "email"]);
});

test("familyMark: só marca enquanto o valor é o que a família informou", () => {
  const informed = { allergies: { at: "2026-12-23T15:00:00Z", value: "Amendoim" } };
  assert.equal(familyMark(informed, "allergies", "Amendoim"), "2026-12-23T15:00:00Z");
  assert.equal(familyMark(informed, "allergies", "Amendoim e leite"), null);
  assert.equal(familyMark(null, "allergies", "Amendoim"), null);
});

test("groupFamilies: um responsável por linha, com todas as crianças e sem e-mail sintético", () => {
  const rows = groupFamilies([
    {
      profileId: "p1", name: "Ana", phone: "(91) 98888-7777", email: "responsavel_91988887777@familia.clinica.local",
      cpf: null, rg: null, lastLoginAt: null, active: true,
      patient: { id: "c1", name: "Bia", address: {}, medication: "x", allergies: "x", comorbidities: "x" },
    },
    {
      profileId: "p1", name: "Ana", phone: "(91) 98888-7777", email: "ana@exemplo.com",
      cpf: "1", rg: "2", lastLoginAt: "2026-12-01T00:00:00Z", active: true,
      patient: { id: "c2", name: "Caio", address: {}, medication: null, allergies: "x", comorbidities: "x" },
    },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, "ana@exemplo.com");
  assert.deepEqual(rows[0].children.map((c) => c.id), ["c1", "c2"]);
  assert.equal(rows[0].lastLoginAt, "2026-12-01T00:00:00Z");
  assert.deepEqual(rows[0].gaps, ["address", "medication"]);
});
