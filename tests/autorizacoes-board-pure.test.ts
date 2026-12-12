// tests/autorizacoes-board-pure.test.ts — situação de cada paciente na área Autorizações (lib/autorizacoes/board-pure.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBoardItem,
  countByTab,
  filterBoard,
  planCheckCandidates,
  requestOutcome,
  rowStep,
  sortBoard,
  tabOf,
  type BoardGuide,
  type BoardRobotJob,
} from "../lib/autorizacoes/board-pure.ts";

const TODAY = "2026-12-07";

function guide(p: Partial<BoardGuide> & Pick<BoardGuide, "id">): BoardGuide {
  return {
    procedureCode: "80011185",
    status: "ativa",
    guideNumber: "123",
    sessionsAuthorized: 8,
    sessionsUsed: 2,
    validFrom: "2026-12-01",
    validTo: "2026-12-31",
    requestedAt: null,
    createdAt: "2026-11-25T10:00:00Z",
    previousId: null,
    ...p,
  };
}

function job(p: Partial<BoardRobotJob> & Pick<BoardRobotJob, "id" | "status">): BoardRobotJob {
  return {
    authorizationId: "nova",
    mode: "autorizar",
    portalGuideNumber: null,
    portalStatus: null,
    requestedAt: "2026-12-05T12:00:00Z",
    finishedAt: null,
    procedureCodes: [],
    ...p,
  };
}

function item(guides: BoardGuide[], jobs: BoardRobotJob[] = [], name = "Ana") {
  return buildBoardItem({ patientId: name, name, cardNumber: "13930105", guides, jobs }, TODAY);
}

test("guia com prazo e sessões fica em dia", () => {
  const i = item([guide({ id: "a", validTo: "2027-02-28" })]);
  assert.equal(i.group, "em_dia");
  assert.equal(i.step.text, "Em dia até 28/02 · 6 de 8 sessões");
});

test("vencendo em até 15 dias ou com poucas sessões pede renovação, a partir da guia vigente", () => {
  const vencendo = item([guide({ id: "a", validTo: "2026-12-20" })]);
  assert.equal(vencendo.step.kind, "renovar");
  assert.equal(vencendo.step.text, "Renovar: vence em 20/12");
  assert.equal(vencendo.step.renewFromId, "a");

  const acabando = item([guide({ id: "a", validTo: "2027-03-01", sessionsUsed: 7 })]);
  assert.equal(acabando.step.text, "Renovar: resta 1 sessão");
});

test("guia vencida ou esgotada sem renovação: sem guia vigente, renova a partir dela", () => {
  const vencida = item([guide({ id: "a", status: "vencida", validTo: "2026-11-30" })]);
  assert.equal(vencida.group, "renovar");
  assert.equal(vencida.step.text, "Sem guia vigente: venceu em 30/11");
  assert.equal(vencida.step.renewFromId, "a");
  assert.equal(item([guide({ id: "a", status: "esgotada" })]).step.text, "Sem guia vigente: sessões acabaram");
});

test("renovação pedida segue o pedido do robô", () => {
  const atual = guide({ id: "a", validTo: "2026-12-20" });
  const nova = guide({ id: "nova", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z", previousId: "a" });

  const semRobo = item([atual, nova]);
  assert.equal(semRobo.step.kind, "enviar_robo");
  assert.equal(semRobo.group, "agir");
  assert.equal(semRobo.step.pendingId, "nova");

  assert.equal(item([atual, nova], [job({ id: "j", status: "simulado" })]).step.kind, "enviar_robo");
  assert.equal(item([atual, nova], [job({ id: "j", status: "em_andamento" })]).group, "aguardando");
  assert.equal(item([atual, nova], [job({ id: "j", status: "aguardando_confirmacao" })]).step.kind, "robo_confirmar");
  assert.equal(item([atual, nova], [job({ id: "j", status: "erro" })]).step.kind, "robo_erro");

  const enviado = item([atual, nova], [job({ id: "j", status: "enviado", portalGuideNumber: "51130994", finishedAt: "2026-12-06T15:00:00Z" })]);
  assert.equal(enviado.group, "aguardando");
  assert.equal(enviado.step.text, "Enviada ao plano em 06/12 · guia 51130994");
});

test("o pedido mais recente do robô vale; pedidos de outra guia não contam", () => {
  const nova = guide({ id: "nova", status: "pendente", previousId: "a" });
  const i = item(
    [guide({ id: "a" }), nova],
    [
      job({ id: "velho", status: "erro", requestedAt: "2026-12-01T10:00:00Z" }),
      job({ id: "novo", status: "enviado", requestedAt: "2026-12-02T10:00:00Z" }),
      job({ id: "outra", authorizationId: "x", status: "aguardando_confirmacao", requestedAt: "2026-12-03T10:00:00Z" }),
    ],
  );
  assert.equal(i.step.kind, "aguardando_plano");
});

test("renovação negada pede ação e renova de novo a partir da guia anterior", () => {
  const i = item([
    guide({ id: "a", status: "vencida", validTo: "2026-11-30" }),
    guide({ id: "n", status: "negada", createdAt: "2026-12-01T10:00:00Z", previousId: "a" }),
  ]);
  assert.equal(i.step.kind, "plano_negou");
  assert.equal(i.group, "agir");
  assert.equal(i.step.renewFromId, "a");
});

test("paciente com várias terapias aparece no grupo da mais urgente", () => {
  const i = item([
    guide({ id: "fono", procedureCode: "80011186", validTo: "2027-03-01" }),
    guide({ id: "psico", procedureCode: "80011185", validTo: "2026-12-10" }),
  ]);
  assert.equal(i.lines.length, 2);
  assert.equal(i.group, "renovar");
  assert.equal(i.step.renewFromId, "psico");
});

test("abas: Pacientes tem todos (A a Z); Aguardando o plano só quem está com o robô ou o plano", () => {
  const atual = guide({ id: "x", validTo: "2026-12-10" });
  const items = [
    item([guide({ id: "1", validTo: "2027-03-01" })], [], "João Pedro"),
    item([guide({ id: "2", validTo: "2026-12-10" })], [], "Bianca"),
    item([guide({ id: "3", status: "vencida", validTo: "2026-11-01" })], [], "Alice"),
    item([atual, guide({ id: "p", status: "pendente", previousId: "x" })], [job({ id: "j", authorizationId: "p", status: "enviado" })], "Caio"),
    item([atual, guide({ id: "q", status: "pendente", previousId: "x" })], [job({ id: "k", authorizationId: "q", status: "em_andamento" })], "Duda"),
  ];
  assert.deepEqual(items.map(tabOf), [null, null, null, "aguardando", "aguardando"]);
  assert.deepEqual(countByTab(items), { pacientes: 5, aguardando: 2, respondeu: 0 });
  assert.deepEqual(sortBoard(filterBoard(items, "", "pacientes"), "pacientes").map((i) => i.name), ["Alice", "Bianca", "Caio", "Duda", "João Pedro"]);
  assert.deepEqual(filterBoard(items, "", "aguardando").map((i) => i.name), ["Caio", "Duda"]);
  assert.deepEqual(filterBoard(items, "joao").map((i) => i.name), ["João Pedro"]);
  assert.equal(filterBoard(items, "3930").length, 5);
  assert.deepEqual(countByTab(items, "bia"), { pacientes: 1, aguardando: 0, respondeu: 0 });
});

test("conferência automática: só guias enviadas pelo robô, as mais antigas primeiro", () => {
  const atual = guide({ id: "a" });
  const p1 = guide({ id: "p1", status: "pendente", previousId: "a" });
  const p2 = guide({ id: "p2", status: "pendente", previousId: "b" });
  const items = [
    item([atual, p1], [job({ id: "j1", authorizationId: "p1", status: "enviado", portalGuideNumber: "1", finishedAt: "2026-12-05T10:00:00Z" })], "Bia"),
    item([guide({ id: "b" }), p2], [job({ id: "j2", authorizationId: "p2", status: "enviado", portalGuideNumber: "2", finishedAt: "2026-12-01T10:00:00Z" })], "Caio"),
    item([guide({ id: "c" })], [], "Dani"),
  ];
  assert.deepEqual(
    planCheckCandidates(items).map((c) => [c.patientName, c.authorizationId, c.portalGuideNumber]),
    [
      ["Caio", "p2", "2"],
      ["Bia", "p1", "1"],
    ],
  );
});

test("terapia nova pedida (sem guia anterior) aparece para mandar ao plano", () => {
  const i = item([guide({ id: "nova", status: "pendente", guideNumber: null, previousId: null })]);
  assert.equal(i.step.kind, "enviar_robo");
  assert.equal(i.step.text, "Terapia nova pedida: enviar ao plano");
  assert.equal(i.step.pendingId, "nova");
  assert.equal(i.lines[0].current, null);
});

test("um pedido do robô leva todas as terapias: a outra pendente também sai de 'enviar ao plano'", () => {
  const to = guide({ id: "to", procedureCode: "25110009", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z" });
  const fono = guide({ id: "fono", procedureCode: "80011187", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z" });
  const enviado = job({ id: "j", authorizationId: "to", status: "enviado", procedureCodes: ["25110009", "80011187"] });
  const i = item([to, fono], [enviado]);
  assert.deepEqual(i.lines.map((l) => l.step.kind), ["aguardando_plano", "aguardando_plano"]);
  assert.equal(i.robotTargetId, null); // nada a mandar: sem botão do robô
  assert.equal(i.lines[1].lastRequest?.id, "j");
});

test("um robô só por paciente: aponta para o pedido em andamento ou para a última simulação", () => {
  const to = guide({ id: "to", procedureCode: "25110009", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z" });
  const fono = guide({ id: "fono", procedureCode: "80011187", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z" });
  assert.equal(item([to, fono]).robotTargetId, "to");
  const simulado = job({ id: "s", authorizationId: "fono", status: "simulado", procedureCodes: ["25110009", "80011187"] });
  assert.equal(item([to, fono], [simulado]).robotTargetId, "fono");
  const erro = job({ id: "e", authorizationId: "fono", status: "erro", procedureCodes: ["80011187"] });
  assert.equal(item([to, fono], [erro]).robotTargetId, "fono");
});

test("histórico: último pedido da terapia, mesmo depois de autorizada, sem os cancelados", () => {
  const ativa = guide({ id: "a", procedureCode: "80011185", validTo: "2027-02-28" });
  const jobs = [
    job({ id: "velho", authorizationId: null, status: "enviado", portalGuideNumber: "51130994", procedureCodes: ["80011185"], requestedAt: "2026-11-28T10:00:00Z" }),
    job({ id: "cancelado", authorizationId: null, status: "cancelado", procedureCodes: ["80011185"], requestedAt: "2026-12-01T10:00:00Z" }),
  ];
  const line = item([ativa], jobs).lines[0];
  assert.equal(line.lastRequest?.id, "velho");
  assert.equal(requestOutcome(line.lastRequest!), "enviado ao plano · guia 51130994");
  assert.equal(requestOutcome(job({ id: "x", status: "simulado" })), "simulação (nada enviado)");
});

test("Aguardando o plano: entra quem tem ao menos uma terapia com o plano, mesmo com outra pedindo ação", () => {
  const psicoAtual = guide({ id: "pa", procedureCode: "90014065", validTo: "2027-01-25" });
  const psico = guide({ id: "ps", procedureCode: "90014065", status: "pendente", previousId: "pa", createdAt: "2026-12-04T10:00:00Z" });
  const to = guide({ id: "to", procedureCode: "25110009", status: "pendente", guideNumber: null, createdAt: "2026-12-04T10:00:00Z" });
  const enviado = job({ id: "j", authorizationId: "ps", status: "enviado", procedureCodes: ["90014065"], finishedAt: "2026-12-06T15:00:00Z" });
  const agatha = item([psicoAtual, psico, to], [enviado], "Agatha");
  assert.equal(agatha.group, "agir"); // a TO ainda precisa ser mandada
  assert.equal(tabOf(agatha), "aguardando");
  const row = rowStep(agatha, "aguardando");
  assert.equal(row.step.kind, "aguardando_plano");
  assert.equal(row.also?.text, "Terapia nova pedida: enviar ao plano");
  assert.equal(rowStep(agatha, "pacientes").step.kind, "enviar_robo");

  const antigo = item(
    [guide({ id: "x" }), guide({ id: "y", status: "pendente", previousId: "x" })],
    [job({ id: "k", authorizationId: "y", status: "enviado", finishedAt: "2026-12-01T10:00:00Z" })],
    "Zeca",
  );
  assert.deepEqual(sortBoard([agatha, antigo], "aguardando").map((i) => i.name), ["Zeca", "Agatha"]);
});

test("robô leu a resposta no portal: a terapia pede conferência, com o que o plano deu para ela", () => {
  const to = guide({ id: "to", procedureCode: "80040055", status: "pendente", guideNumber: null, createdAt: "2026-12-03T10:00:00Z" });
  const aba = guide({ id: "aba", procedureCode: "80040061", status: "pendente", guideNumber: null, createdAt: "2026-12-03T10:00:00Z" });
  const planCheck = {
    checkedAt: "2026-12-08T12:00:00Z",
    situation: "parcial" as const,
    portalText: "Autorizada parcialmente",
    operatorGuide: "23646080",
    password: "236460803",
    validUntil: "2027-03-03",
    authorizedOn: "2026-12-07",
    items: [
      { code: "80040055", description: "TO", requested: 2, authorized: 2, canceled: false },
      { code: "80040061", description: "ABA", requested: 2, authorized: 0, canceled: false },
    ],
  };
  const enviado = job({ id: "j", authorizationId: "to", status: "enviado", procedureCodes: ["80040055", "80040061"], planCheck });
  const i = item([to, aba], [enviado]);
  assert.deepEqual(
    i.lines.map((l) => [l.step.kind, l.step.text]),
    [
      ["plano_respondeu", "Plano autorizou 2 de 2 sessões: conferir"],
      ["plano_respondeu", "Plano não autorizou esta terapia: conferir"],
    ],
  );
  assert.equal(i.group, "agir");

  const semResposta = job({ id: "k", authorizationId: "to", status: "enviado", procedureCodes: ["80040055"], planCheck: { ...planCheck, situation: "pendente" as const } });
  assert.equal(item([to], [semResposta]).lines[0].step.kind, "aguardando_plano");
});

test("painel por pedido: guia antiga é o Pedido 1, o envio do robô é o Pedido 2 com as terapias dele", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const psico = guide({ id: "psico", procedureCode: "90014065", guideNumber: "50426486", validFrom: "2026-11-25", validTo: "2027-01-25", sessionsAuthorized: 4, sessionsUsed: 0 });
  const renova = guide({ id: "psico2", procedureCode: "90014065", status: "pendente", guideNumber: null, previousId: "psico", createdAt: "2026-12-07T20:00:00Z" });
  const to = guide({ id: "to", procedureCode: "25110009", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const nutri = guide({ id: "nutri", procedureCode: "92011001", status: "pendente", guideNumber: null, createdAt: "2026-12-08T01:00:00Z" });
  const enviado = job({ id: "j2", authorizationId: "to", status: "enviado", portalGuideNumber: "52645798", procedureCodes: ["25110009", "90014065"], requestedAt: "2026-12-07T21:35:00Z" });
  const orders = buildOrders(item([psico, renova, to, nutri], [enviado]));

  assert.deepEqual(
    orders.map((o) => [o.number, o.kind, o.entries.map((e) => `${e.line.procedureCode}:${e.role}`)]),
    [
      [3, "preparo", ["92011001:pedido"]],
      [2, "enviado", ["25110009:pedido", "90014065:pedido"]],
      [1, "guia", ["90014065:guia"]],
    ],
  );
  assert.equal(orders[2].guideNumber, "50426486");
  assert.equal(orders[2].entries[0].text, "Renovação no Pedido 2");
  assert.equal(orders[1].guideNumber, "52645798");
  assert.equal(orders[0].robotTargetId, "nutri");
});

test("painel por pedido: guias com o mesmo número viram um pedido só", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const a = guide({ id: "a", procedureCode: "80040055", guideNumber: "23646080", validTo: "2027-03-03" });
  const b = guide({ id: "b", procedureCode: "80040062", guideNumber: "23646080", validTo: "2027-03-03" });
  const orders = buildOrders(item([a, b]));
  assert.equal(orders.length, 1);
  assert.equal(orders[0].entries.length, 2);
});

test("robô clicou em Autorizar sem ler a resposta: fica em Aguardando o plano até ele conferir no portal", () => {
  const to = guide({ id: "to", procedureCode: "80040055", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const verificar = job({ id: "v", authorizationId: "to", status: "verificar", portalGuideNumber: "52646936", procedureCodes: ["80040055"] });
  const i = item([to], [verificar]);
  assert.equal(i.lines[0].step.kind, "robo_verificar");
  assert.equal(tabOf(i), "aguardando");
  const naoAchou = job({ ...verificar, planCheck: { checkedAt: "2026-12-08T10:00:00Z", situation: "nao_encontrada" as const, portalText: null, operatorGuide: null, password: null, validUntil: null, authorizedOn: null, items: [] } });
  assert.equal(item([to], [naoAchou]).lines[0].step.group, "agir");
});

test("robô leu EM ANÁLISE no portal: a terapia mostra a situação do plano", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const to = guide({ id: "to", procedureCode: "80040055", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const planCheck = { checkedAt: "2026-12-08T12:29:00Z", situation: "pendente" as const, portalText: "EM ANÁLISE", operatorGuide: "23977574", password: null, validUntil: null, authorizedOn: null, items: [] };
  const i = item([to], [job({ id: "j", authorizationId: "to", status: "enviado", portalGuideNumber: "52646936", procedureCodes: ["80040055"], planCheck })]);
  assert.equal(i.lines[0].step.text, "Em análise no plano · conferido em 08/12 · guia 52646936");
  assert.equal(tabOf(i), "aguardando");
  assert.equal(buildOrders(i)[0].entries[0].text, "Em análise no plano");
});

test("aba Plano respondeu: quem tem resposta lida no portal para conferir", async () => {
  const { tabsOf, countByTab, filterBoard } = await import("../lib/autorizacoes/board-pure.ts");
  const to = guide({ id: "to", procedureCode: "80040055", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const fono = guide({ id: "fono", procedureCode: "80011186", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const planCheck = {
    checkedAt: "2026-12-08T12:29:00Z", situation: "autorizada" as const, portalText: "AUTORIZADA", operatorGuide: "23977574", password: "1", validUntil: null, authorizedOn: null,
    items: [{ code: "80040055", description: "TO", requested: 1, authorized: 1, canceled: false }],
  };
  const respondido = item([to], [job({ id: "j", authorizationId: "to", status: "enviado", procedureCodes: ["80040055"], planCheck })], "Leonardo");
  const esperando = item([fono], [job({ id: "k", authorizationId: "fono", status: "enviado", procedureCodes: ["80011186"] })], "Bia");
  assert.deepEqual(tabsOf(respondido), ["respondeu"]);
  assert.deepEqual(tabsOf(esperando), ["aguardando"]);
  assert.deepEqual(countByTab([respondido, esperando]), { pacientes: 2, aguardando: 1, respondeu: 1 });
  assert.deepEqual(filterBoard([respondido, esperando], "", "respondeu").map((i) => i.name), ["Leonardo"]);
});

test("guia TISS baixada pelo robô aparece no pedido enviado e, depois de registrada, na guia", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const planCheck = {
    checkedAt: "2026-12-08T12:29:00Z", situation: "autorizada" as const, portalText: "AUTORIZADA", operatorGuide: "23977574", password: "239775741", validUntil: null, authorizedOn: null,
    items: [{ code: "80040055", description: "TO", requested: 1, authorized: 1, canceled: false }], tissDocumentId: "doc-tiss",
  };
  const pend = guide({ id: "to", procedureCode: "80040055", status: "pendente", guideNumber: null, createdAt: "2026-12-07T20:00:00Z" });
  const enviado = job({ id: "j", authorizationId: "to", status: "enviado", procedureCodes: ["80040055"], planCheck });
  assert.equal(buildOrders(item([pend], [enviado]))[0].tissDocumentId, "doc-tiss");
  const registrada = guide({ id: "to2", procedureCode: "80040055", guideNumber: "23977574", validFrom: "2026-12-01", validTo: "2026-12-31" });
  const orders = buildOrders(item([registrada], [enviado]));
  assert.equal(orders[0].kind, "guia");
  assert.equal(orders[0].tissDocumentId, "doc-tiss");
});

test("guia antiga: busca da guia TISS pelo robô liga o PDF à guia ou avisa que não achou", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const antiga = guide({ id: "g", procedureCode: "90014065", guideNumber: "50427687", validTo: "2027-01-25" });
  const achou = job({ id: "l", authorizationId: "g", status: "enviado", portalGuideNumber: "50427687", planCheck: {
    checkedAt: "2026-12-08T13:00:00Z", situation: "autorizada" as const, portalText: "AUTORIZADA", operatorGuide: "1", password: "2", validUntil: null, authorizedOn: null, items: [], tissDocumentId: "doc" } });
  assert.equal(buildOrders(item([antiga], [achou]))[0].tissDocumentId, "doc");
  const naoAchou = job({ id: "m", authorizationId: "g", status: "enviado", portalGuideNumber: "50427687", planCheck: {
    checkedAt: "2026-12-08T13:00:00Z", situation: "nao_encontrada" as const, portalText: null, operatorGuide: null, password: null, validUntil: null, authorizedOn: null, items: [] } });
  const o = buildOrders(item([antiga], [naoAchou]))[0];
  assert.equal(o.tissDocumentId, null);
  assert.equal(o.tissNotFound, true);
});

test("registro automático: a guia gravada pelo robô mostra quando e de qual pedido (para desfazer)", async () => {
  const { buildOrders } = await import("../lib/autorizacoes/board-pure.ts");
  const ativa = guide({ id: "to", procedureCode: "80040055", guideNumber: "23977574", validFrom: "2026-12-01", validTo: "2026-12-31" });
  const j = job({ id: "j", authorizationId: "to", status: "enviado", procedureCodes: ["80040055"], autoRegistered: { at: "2026-12-08T13:00:00Z", ids: ["to"] } });
  const o = buildOrders(item([ativa], [j]))[0];
  assert.equal(o.kind, "guia");
  assert.deepEqual(o.autoRegistered, { jobId: "j", at: "2026-12-08T13:00:00Z" });
  assert.equal(buildOrders(item([ativa], [{ ...j, autoRegistered: null }]))[0].autoRegistered, null);
});

test("renewalCandidates: guia acabando ou vencida há pouco, sem pedido ainda", async () => {
  const { renewalCandidates } = await import("../lib/autorizacoes/board-pure.ts");
  const acabando = guide({ id: "a", procedureCode: "90014065", sessionsAuthorized: 4, sessionsUsed: 3, validTo: "2027-01-25" });
  const emDia = guide({ id: "b", procedureCode: "80040055", sessionsAuthorized: 10, sessionsUsed: 0, validTo: "2027-03-01" });
  const vencidaRecente = guide({ id: "c", procedureCode: "80011186", status: "vencida", validTo: "2026-11-30" });
  const vencidaAntiga = guide({ id: "d", procedureCode: "80040063", status: "vencida", validTo: "2026-09-30" });
  const i = item([acabando, emDia, vencidaRecente, vencidaAntiga]);
  assert.deepEqual(
    renewalCandidates(i, "2026-12-08").map((c) => [c.previousId, c.sessions]),
    [["c", 8], ["a", 4]],
  );
  const comPedido = item([acabando, guide({ id: "p", procedureCode: "90014065", status: "pendente", previousId: "a", createdAt: "2026-12-07T10:00:00Z" })]);
  assert.deepEqual(renewalCandidates(comPedido, "2026-12-08"), []);
});

test("paciente novo do plano sem guia: entra pedindo o primeiro pedido", () => {
  const novo = buildBoardItem({ patientId: "n", name: "Novo", cardNumber: "1", guides: [], jobs: [], isNew: true }, "2026-12-09");
  assert.equal(novo.step.text, "Cadastro novo: fazer o primeiro pedido");
  assert.equal(novo.group, "agir");
  const antigo = buildBoardItem({ patientId: "a", name: "Antigo", cardNumber: "1", guides: [], jobs: [] }, "2026-12-09");
  assert.equal(antigo.step.text, "Sem guia registrada");
});
