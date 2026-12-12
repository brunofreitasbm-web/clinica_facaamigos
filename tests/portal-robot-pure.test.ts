// tests/portal-robot-pure.test.ts
//
// Robô de autorização no portal do plano: validação do pedido, mês de
// referência, agente ligado e transições de status (lib/portal-robot-pure.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAgentFinish,
  canCancel,
  statusAtSummary,
  fillProcedureDescriptions,
  formatReferenceMonth,
  isAgentOnline,
  mergeProcedures,
  normalizeProfessional,
  robotPortalForInsurer,
  laudoMimeFromPath,
  normalizeAgentName,
  normalizeRequest,
  suggestedReferenceMonth,
  type PortalRobotRequestInput,
} from "../lib/portal-robot-pure.ts";

const base: PortalRobotRequestInput = {
  mode: "autorizar",
  cardNumber: "9945 603",
  cid: "f84.0",
  referenceMonth: "2026-12",
  professional: { name: "  edson   bechara ", council: "crm", register: "11.127", uf: "pa", cbo: "225112" },
  procedures: [{ code: "80011186", description: "Psicologia", quantity: "4" }, { code: "", description: "", quantity: "" }],
  laudoFileId: "file-1",
};

test("normaliza carteirinha, CID, médico e terapias", () => {
  const r = normalizeRequest(base);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.value.card_number, "9945603");
  assert.equal(r.value.cid, "F84.0");
  assert.deepEqual(r.value.professional, { name: "EDSON BECHARA", council: "CRM", register: "11127", uf: "PA", cbo: "225112" });
  assert.deepEqual(r.value.procedures, [{ code: "80011186", description: "Psicologia", quantity: 4 }]);
});

test("CID-11 (6A02) é recusado com explicação", () => {
  const r = normalizeRequest({ ...base, cid: "6A02" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /CID-10/);
});

test("sem terapia, sem laudo, CBO curto ou mês inválido: erro", () => {
  assert.equal(normalizeRequest({ ...base, procedures: [] }).ok, false);
  assert.equal(normalizeRequest({ ...base, laudoFileId: "" }).ok, false);
  assert.equal(normalizeRequest({ ...base, professional: { ...base.professional, cbo: "2251" } }).ok, false);
  assert.equal(normalizeRequest({ ...base, referenceMonth: "2026-13" }).ok, false);
  assert.equal(normalizeRequest({ ...base, procedures: [{ code: "80011186", description: "", quantity: 0 }] }).ok, false);
});

test("mês sugerido: a partir do dia 15 vale o mês seguinte", () => {
  assert.equal(suggestedReferenceMonth(new Date("2026-11-14T15:00:00Z")), "2026-11");
  assert.equal(suggestedReferenceMonth(new Date("2026-11-15T15:00:00Z")), "2026-12");
  assert.equal(suggestedReferenceMonth(new Date("2026-12-20T15:00:00Z")), "2027-01");
});

test("agente ligado só com sinal recente", () => {
  const now = new Date("2026-11-06T12:00:00Z");
  assert.equal(isAgentOnline("2026-11-06T11:59:10Z", now), true);
  assert.equal(isAgentOnline("2026-11-06T11:50:00Z", now), false);
  assert.equal(isAgentOnline(null, now), false);
});

test("enviado/verificar só depois da confirmação; simulado só no modo simular", () => {
  assert.equal(canAgentFinish("confirmado", "enviado", "autorizar"), true);
  assert.equal(canAgentFinish("aguardando_confirmacao", "enviado", "autorizar"), false);
  assert.equal(canAgentFinish("em_andamento", "verificar", "autorizar"), false);
  assert.equal(canAgentFinish("aguardando_confirmacao", "simulado", "simular"), true);
  assert.equal(canAgentFinish("aguardando_confirmacao", "simulado", "autorizar"), false);
  assert.equal(canAgentFinish("em_andamento", "erro", "autorizar"), true);
  assert.equal(canAgentFinish("confirmado", "erro", "autorizar"), false);
});

test("cancelar só antes da confirmação", () => {
  assert.equal(canCancel("aguardando_confirmacao"), true);
  assert.equal(canCancel("confirmado"), false);
  assert.equal(canCancel("enviado"), false);
});

test("formata o mês de referência", () => {
  assert.equal(formatReferenceMonth("2026-12"), "dez/2026");
  assert.equal(formatReferenceMonth(null), "—");
});

test("nome do computador do robô: espaços normalizados, vazio e longo recusados", () => {
  assert.deepEqual(normalizeAgentName("  Computador   da recepção "), { ok: true, value: "Computador da recepção" });
  assert.equal(normalizeAgentName("").ok, false);
  assert.equal(normalizeAgentName(null).ok, false);
  assert.equal(normalizeAgentName("x".repeat(61)).ok, false);
});

test("anexo do laudo: só PDF, JPG e PNG, pelo nome do arquivo", () => {
  assert.equal(laudoMimeFromPath("p1/doc/Laudo_Final.PDF"), "application/pdf");
  assert.equal(laudoMimeFromPath("x/foto.jpeg"), "image/jpeg");
  assert.equal(laudoMimeFromPath("x/foto.png"), "image/png");
  assert.equal(laudoMimeFromPath("x/foto.heic"), null);
  assert.equal(laudoMimeFromPath("sem-extensao"), null);
});

test("plano atendido pelo robô pelo nome cadastrado", () => {
  assert.equal(robotPortalForInsurer("IASEP"), "conecta");
  assert.equal(robotPortalForInsurer("Iasep - Servidores"), "conecta");
  assert.equal(robotPortalForInsurer("Unimed Belém"), null);
  assert.equal(robotPortalForInsurer(null), null);
});

test("formulário do robô: último pedido + terapias pedidas agora", () => {
  const anterior = [
    { code: "80011185", description: "Psicologia", quantity: 8 },
    { code: "80011186", description: "Fono", quantity: 4 },
  ];
  const pedidas = [
    { code: "80011185", description: "", quantity: 12 },
    { code: "80011187", description: "", quantity: 6 },
  ];
  assert.deepEqual(mergeProcedures(anterior, pedidas), [
    { code: "80011185", description: "Psicologia", quantity: 12 },
    { code: "80011186", description: "Fono", quantity: 4 },
    { code: "80011187", description: "", quantity: 6 },
  ]);
  assert.equal(anterior[0].quantity, 8); // não altera o pedido anterior
});

test("fillProcedureDescriptions: só preenche descrição vazia, casando o código só pelos números", () => {
  const out = fillProcedureDescriptions(
    [
      { code: "80011186", description: "", quantity: 8 },
      { code: "80011187", description: "Fono do pedido", quantity: 4 },
      { code: "99999999", description: "", quantity: 2 },
    ],
    { "8.001.118-6": "SESSÃO DE TERAPIA OCUPACIONAL", "80011187": "FONOAUDIOLOGIA" },
  );
  assert.equal(out[0].description, "SESSÃO DE TERAPIA OCUPACIONAL");
  assert.equal(out[1].description, "Fono do pedido");
  assert.equal(out[2].description, "");
});

test("normalizeProfessional: limpa os campos e exige nome, nº e CBO de 6 dígitos", () => {
  const ok = normalizeProfessional({ name: " ana  souza ", council: "", register: "12.345", uf: "pará", cbo: "225-112" });
  assert.deepEqual(ok, { ok: true, value: { name: "ANA SOUZA", council: "CRM", register: "12345", uf: "PA", cbo: "225112" } });
  assert.equal(normalizeProfessional({ name: "Ana", register: "" }).ok, false);
  assert.equal(normalizeProfessional({ name: "Ana", register: "1", cbo: "123" }).ok, false);
  assert.equal(normalizeProfessional(null).ok, false);
});

test("classifyPlanSituation: texto do portal vira situação do CRM", async () => {
  const { classifyPlanSituation, isFinalSituation } = await import("../lib/portal-robot-pure.ts");
  assert.equal(classifyPlanSituation("Autorizada parcialmente"), "parcial");
  assert.equal(classifyPlanSituation("AUTORIZADA"), "autorizada");
  assert.equal(classifyPlanSituation("Negada"), "negada");
  assert.equal(classifyPlanSituation("Não autorizada"), "negada");
  assert.equal(classifyPlanSituation("Em análise"), "pendente");
  assert.equal(classifyPlanSituation(""), "pendente");
  assert.equal(isFinalSituation("parcial"), true);
  assert.equal(isFinalSituation("pendente"), false);
});

test("normalizePlanCheck: limpa o que o robô leu nos Detalhes da guia", async () => {
  const { normalizePlanCheck, planItemFor } = await import("../lib/portal-robot-pure.ts");
  const check = normalizePlanCheck(
    {
      found: true,
      situation: "Autorizada parcialmente",
      operator_guide: "23646080",
      password: "236460803",
      valid_until: "03/03/2027",
      authorized_on: "07/12/2026",
      items: [
        { code: "80040055 - TERAPIA OCUPACIONAL", description: "TERAPIA OCUPACIONAL - PACOTE MENSAL", requested: "2", authorized: "2", canceled: "Não" },
        { code: "80040065", description: "TO C/ INTEGRAÇÃO SENSORIAL", requested: 4, authorized: 0, canceled: "Não" },
        { code: "", description: "lixo" },
      ],
    },
    new Date("2026-12-08T12:00:00Z"),
  );
  assert.equal(check.situation, "parcial");
  assert.equal(check.validUntil, "2027-03-03");
  assert.equal(check.authorizedOn, "2026-12-07");
  assert.equal(check.items.length, 2);
  assert.equal(planItemFor(check, "8004.0055")?.authorized, 2);
  assert.equal(planItemFor(check, "80040065")?.authorized, 0);
  assert.equal(planItemFor(check, "99999999"), null);
  assert.equal(normalizePlanCheck({ found: false }, new Date()).situation, "nao_encontrada");
});

test("withNewerRequests: terapia pedida depois do rascunho entra; a tirada antes continua fora", async () => {
  const { withNewerRequests } = await import("../lib/portal-robot-pure.ts");
  const saved = [{ code: "25110009", description: "", quantity: "1" }];
  const requested = [
    { code: "25110009", description: "", quantity: 8 },
    { code: "92011001", description: "", quantity: 8 },
    { code: "90014065", description: "", quantity: 4 },
  ];
  const since = { "25110009": "2026-12-07T20:00:00Z", "92011001": "2026-12-08T02:05:00Z", "90014065": "2026-12-07T21:00:00Z" };
  const out = withNewerRequests(saved, requested, since, "2026-12-08T02:00:12Z");
  assert.deepEqual(out.map((p) => [p.code, String(p.quantity)]), [["25110009", "1"], ["92011001", "8"]]);
});

test("monthRange e pendingWasSent", async () => {
  const { monthRange, pendingWasSent } = await import("../lib/portal-robot-pure.ts");
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthRange("2027-02"), { from: "2027-02-01", to: "2027-02-28" });
  const row = { id: "n", code: "92011001", createdAt: "2026-12-08T02:00:00Z" };
  assert.equal(pendingWasSent(row, []), false);
  assert.equal(pendingWasSent(row, [{ authorizationId: "n", procedureCodes: [], requestedAt: "2026-12-01T00:00:00Z" }]), true);
  assert.equal(pendingWasSent(row, [{ authorizationId: "x", procedureCodes: ["92011001"], requestedAt: "2026-12-08T03:00:00Z" }]), true);
  assert.equal(pendingWasSent(row, [{ authorizationId: "x", procedureCodes: ["92011001"], requestedAt: "2026-12-01T00:00:00Z" }]), false);
});

test("normalizeRequest: outros anexos sem repetir o principal nem o mesmo arquivo, até o limite", () => {
  const r = normalizeRequest({ ...base, laudoFileId: "a", extraFileIds: ["b", "a", "b", "", "c", "d", "e", "f"] });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.value.extraFileIds, ["b", "c", "d", "e"]);
  const sem = normalizeRequest(base);
  if (sem.ok) assert.deepEqual(sem.value.extraFileIds, []);
});

test("planRegistration: autorizada parcial registra cada terapia como veio; sem item fica para a recepção", async () => {
  const { planRegistration } = await import("../lib/portal-robot-pure.ts");
  const check = {
    checkedAt: "2026-12-08T12:00:00Z", situation: "parcial" as const, portalText: "AUTORIZADA PARCIALMENTE", operatorGuide: "23646080", password: "236460803",
    validUntil: "2026-12-20", authorizedOn: "2026-12-07",
    items: [
      { code: "80040055", description: "TO", requested: 2, authorized: 2, canceled: false },
      { code: "80040065", description: "TO IS", requested: 4, authorized: 0, canceled: false },
    ],
  };
  const pend = [
    { id: "a", code: "80040055", validFrom: "2026-12-01", validTo: "2026-12-31" },
    { id: "b", code: "80040065", validFrom: "2026-12-01", validTo: "2026-12-31" },
    { id: "c", code: "99999999", validFrom: "2026-12-01", validTo: "2026-12-31" },
  ];
  assert.deepEqual(planRegistration(pend, check), [
    { id: "a", outcome: "autorizada", guideNumber: "23646080", sessions: 2, validFrom: "2026-12-01", validTo: "2026-12-20" },
    { id: "b", outcome: "negada" },
  ]);
  assert.deepEqual(planRegistration(pend.slice(0, 1), { ...check, situation: "negada" }), [{ id: "a", outcome: "negada" }]);
  assert.deepEqual(planRegistration(pend, { ...check, situation: "pendente" }), []);
  assert.deepEqual(planRegistration(pend.slice(0, 1), { ...check, operatorGuide: null }), []); // a senha não substitui o nº da guia
});

test("robotHealthAlert: desligado, erros seguidos ou tudo certo", async () => {
  const { robotHealthAlert } = await import("../lib/portal-robot-pure.ts");
  const now = new Date("2026-12-08T15:00:00Z");
  assert.equal(robotHealthAlert({ lastSeenAt: "2026-12-08T14:59:30Z", now, recentStatuses: ["enviado", "erro"], lastError: null }), null);
  const off = robotHealthAlert({ lastSeenAt: "2026-12-08T14:00:00Z", now, recentStatuses: [], lastError: null });
  assert.equal(off?.kind, "offline");
  assert.match(off!.text, /desde 08\/12.*11:00/);
  const err = robotHealthAlert({ lastSeenAt: "2026-12-08T14:59:30Z", now, recentStatuses: ["erro", "erro", "enviado"], lastError: "portal fora do ar" });
  assert.equal(err?.kind, "errors");
  assert.match(err!.text, /últimos 2 pedidos.*portal fora do ar/);
});

test("ao chegar no resumo, 'Enviar ao plano' já sai confirmado e 'Só simular' espera", () => {
  assert.equal(statusAtSummary("autorizar"), "confirmado");
  assert.equal(statusAtSummary("simular"), "aguardando_confirmacao");
});
