// tests/portal-billing-pure.test.ts
//
// Cobrança no portal do plano pelo robô (lib/portal-billing-pure.ts): CBO pelo conselho,
// o que bloqueia uma guia e o que vai no pedido do robô.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBillingGuides,
  cboFor,
  clinicDate,
  councilAcronym,
  defaultBillingMonth,
  manualBillingPayload,
  parseGuideNumbers,
  registerNumber,
  versionAtLeast,
  type BillingAuthorizationRow,
  type BillingJobRow,
  type BillingSessionRow,
  type BillingTherapistRow,
} from "../lib/portal-billing-pure.ts";

const auth: BillingAuthorizationRow = {
  id: "a1",
  guideNumber: "22483829",
  password: "22483829",
  procedureCode: "90014065",
  patientId: "p1",
  patientName: "Daniel Pinheiro",
  cardNumber: "13559505",
};
const isabela: BillingTherapistRow = {
  id: "t1",
  name: "Isabela Souza",
  cpf: "123.456.789-01",
  councilType: "CRP",
  councilNumber: "10/12345",
  councilUf: "PA",
  discipline: "psicologia",
};
const session = (id: string, day: string, therapistId = "t1"): BillingSessionRow => ({
  appointmentId: id,
  authorizationId: "a1",
  startsAt: `2026-11-${day}T13:00:00Z`,
  therapistId,
  discipline: "psicologia",
});
const job = (over: Partial<BillingJobRow>): BillingJobRow => ({
  id: "j1",
  authorizationId: "a1",
  status: "enviado",
  mode: "autorizar",
  appointmentIds: [],
  requestedAt: "2026-11-30T20:00:00Z",
  finishedAt: "2026-11-30T20:05:00Z",
  error: null,
  billingGuideNumber: "52996745",
  portalId: "101368234",
  message: null,
  ...over,
});
const build = (over: Partial<Parameters<typeof buildBillingGuides>[0]> = {}) =>
  buildBillingGuides({
    month: "2026-11",
    authorizations: [auth],
    sessions: [session("s1", "25"), session("s2", "26")],
    therapists: [isabela],
    jobs: [],
    providerGuides: { "22483829": "51684918" },
    ...over,
  });

test("CBO pelo conselho e, no CREFITO, pela terapia", () => {
  assert.equal(cboFor("CRP 10/12345", null), "251510");
  assert.equal(cboFor("Crefono", "fonoaudiologia"), "223810");
  assert.equal(cboFor("CREFITO", "terapia_ocupacional"), "223905");
  assert.equal(cboFor("CREFITO", "fisioterapia"), "223605");
  assert.equal(cboFor(null, "fono"), "223810");
  assert.equal(cboFor(null, "outra"), null);
  assert.equal(councilAcronym("CRFa 6/1234"), "CREFONO");
  assert.equal(registerNumber(null, "CRP 06/123456"), "123456");
  assert.equal(registerNumber("10101", "CRM"), "10101");
});

test("datas no fuso da clínica e mês que a tela abre", () => {
  assert.equal(clinicDate("2026-12-01T02:00:00Z"), "30/11/2026");
  assert.equal(defaultBillingMonth("2026-12-05"), "2026-11");
  assert.equal(defaultBillingMonth("2026-11-28"), "2026-11");
  assert.equal(defaultBillingMonth("2027-01-03"), "2026-12");
});

test("guia pronta leva sessões, profissional com CPF e o nº da guia do prestador", () => {
  const [g] = build();
  assert.equal(g.state.kind, "pronta");
  assert.equal(g.guideNumber, "51684918");
  assert.deepEqual(
    g.payload?.sessions.map((s) => s.date),
    ["25/11/2026", "26/11/2026"],
  );
  assert.equal(g.payload?.professionals[0].cpf, "12345678901");
  assert.equal(g.payload?.professionals[0].cbo, "251510");
  assert.equal(g.payload?.professionals[0].register, "12345");
});

test("sem CPF do terapeuta, a guia fica bloqueada dizendo o que fazer", () => {
  const [g] = build({ therapists: [{ ...isabela, cpf: null }] });
  assert.equal(g.state.kind, "bloqueada");
  assert.match(g.state.kind === "bloqueada" ? g.state.text : "", /Falta o CPF de Isabela/);
  assert.equal(g.payload, null);
});

test("sessões já cobradas não voltam; a guia aparece como cobrada", () => {
  const [g] = build({ jobs: [job({ appointmentIds: ["s1", "s2"] })] });
  assert.equal(g.state.kind, "cobrada");
  assert.equal(g.state.kind === "cobrada" ? g.state.billingGuideNumber : null, "52996745");
});

test("sessão nova depois da cobrança fica pronta só com ela", () => {
  const [g] = build({ sessions: [session("s1", "25"), session("s2", "26"), session("s3", "27")], jobs: [job({ appointmentIds: ["s1", "s2"] })] });
  assert.equal(g.state.kind, "pronta");
  assert.deepEqual(g.payload?.sessions.map((s) => s.appointment_id), ["s3"]);
});

test("simulação não conta como cobrada; pedido aberto mostra o robô trabalhando", () => {
  const [sim] = build({ jobs: [job({ mode: "simular", status: "simulado", appointmentIds: ["s1", "s2"] })] });
  assert.equal(sim.state.kind, "pronta");
  const [open] = build({ jobs: [job({ status: "em_andamento", finishedAt: null })] });
  assert.equal(open.state.kind, "no_robo");
});

test("sessão de dezembro fica fora da cobrança de novembro", () => {
  const out = build({ sessions: [{ ...session("s9", "25"), startsAt: "2026-12-02T13:00:00Z" }] });
  assert.equal(out.length, 0);
});

test("versão mínima do agente", () => {
  assert.equal(versionAtLeast("1.6.0", "1.6.0"), true);
  assert.equal(versionAtLeast("1.10.0", "1.6.0"), true);
  assert.equal(versionAtLeast("1.5.3", "1.6.0"), false);
  assert.equal(versionAtLeast(null, "1.6.0"), false);
});

test("números digitados: um por linha ou separados, sem repetir", () => {
  assert.deepEqual(parseGuideNumbers("51684918\n 22483829, 51684918;  abc 12"), ["51684918", "22483829"]);
});

test("cobrança manual salva leva as sessões até o pedido; as depois voltam", () => {
  const [g] = build({
    sessions: [session("s1", "25"), session("s2", "26"), session("s3", "28")],
    jobs: [job({ manual: true, appointmentIds: [], requestedAt: "2026-11-27T12:00:00Z" })],
  });
  assert.equal(g.state.kind, "pronta");
  assert.deepEqual(g.payload?.sessions.map((s) => s.appointment_id), ["s3"]);
});

test("pedido manual leva o número digitado e um profissional", () => {
  const p = manualBillingPayload({
    typedNumber: "51684918",
    authorization: auth,
    providerGuide: null,
    professional: { key: "t1", name: "Isabela", cpf: "12345678901", council: "CRP", register: "12345", uf: "PA", cbo: "251510" },
  });
  assert.equal(p.manual, true);
  assert.equal(p.typed_number, "51684918");
  assert.equal(p.operator_guide, "22483829");
  assert.deepEqual(p.sessions, []);
});

test("pedido manual de guia fora do CRM vai só com o número digitado", () => {
  const p = manualBillingPayload({
    typedNumber: "51684918",
    authorization: null,
    providerGuide: null,
    professional: { key: "t1", name: "Isabela", cpf: "12345678901", council: "CRP", register: "12345", uf: "PA", cbo: "251510" },
  });
  assert.equal(p.patient_name, null);
  assert.equal(p.operator_guide, null);
  assert.equal(p.typed_number, "51684918");
});
