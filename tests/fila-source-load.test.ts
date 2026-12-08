// Teste de caracterização de lib/fila/fila-source.ts e lib/fila/load-fila.ts:
// do item da fila (PendingQueueItem) ao item da Fila de entrada, regra "adiado = prazo > 7 dias à frente"
// e o carregamento da página (só Autorizações, sem conversas encerradas).
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildWorld, draftRow, ago, ahead, NOW_MS, DAY, HOUR, type WorldSpec } from "./helpers/fila-fixtures.ts";
import { ok } from "./helpers/fila-fake-supabase.ts";

const CLINIC = "c0000000-0000-0000-0000-000000000001";
const SEVEN_DAYS = 7 * DAY;

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
});
afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

type Q = Parameters<Awaited<typeof import("@/lib/fila/fila-source")>["buildFilaItems"]>[0][number];

const noPendencies = { pills: [], hasPlan: false, missingCount: 0, summary: "" };
const pipeline = (over: Record<string, unknown> = {}) => ({
  authorization: "pendente",
  guideSentAt: null,
  guideSentByName: null,
  authorizedAt: null,
  authorizedByName: null,
  authorizedGuide: null,
  authorizationId: null,
  schedulingEnabledAt: null,
  returned: null,
  planDeniedAt: null,
  planAskedMoreDocsAt: null,
  suggestedGuide: null,
  registered: false,
  ...over,
});
const pd = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  patientId: null,
  patientName: "Ana",
  patientStatus: null,
  sourcePhone: "+5591900000001",
  source: "whatsapp",
  status: "extracted",
  pipeline: pipeline(),
  createdAt: ago(3 * DAY),
  guardianMessage: null,
  files: [],
  facts: [],
  warnings: [],
  error: null,
  messages: [],
  documentRequests: [],
  pendencies: noPendencies,
  ...over,
});
const qi = (over: Record<string, unknown> = {}): Q =>
  ({ id: "cadastro-ia-d1", category: "cadastro_assistido_ia", categoryLabel: "", patientId: null, patientName: "Ana", detail: "", urgencyLabel: "", href: "", draftId: "d1", draft: pd(), ...over }) as unknown as Q;

test("item com rascunho vira item de família; sem rascunho e sem paciente direto é descartado", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const items = buildFilaItems(
    [qi(), qi({ id: "guia-vence-g1", category: "guia_vencendo", draft: undefined, draftId: undefined }), qi({ id: "cadastro-p1", category: "cadastro_incompleto", draft: undefined })],
    NOW_MS,
  );
  assert.deepEqual(items.map((i) => [i.id, i.kind, i.draftId]), [["cadastro-ia-d1", "draft", "d1"]]);
});

test("a ordem de entrada é mantida (a ordenação é feita depois, por sortFila)", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const items = buildFilaItems(
    [qi({ id: "b", draft: pd({ id: "b", createdAt: ago(1 * DAY) }) }), qi({ id: "a", draft: pd({ id: "a", createdAt: ago(9 * DAY) }) })],
    NOW_MS,
  );
  assert.deepEqual(items.map((i) => i.id), ["b", "a"]);
});

test("paciente direto vira item de paciente; direto SEM patientId cai no ramo do rascunho e some", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const direct = {
    patientId: "p1",
    patientName: "Direto",
    createdAt: "2026-11-10T15:00:00.000Z",
    guardianName: "Mae",
    guardianPhone: "+5591900000100",
    planLabel: "Unimed",
    planKnown: true,
  };
  const items = buildFilaItems(
    [
      qi({ id: "paciente-plano-p1", category: "paciente_aguardando_plano", patientId: "p1", patientName: "Direto", draft: undefined, directPatient: direct }),
      qi({ id: "paciente-plano-x", category: "paciente_aguardando_plano", patientId: null, draft: undefined, directPatient: { ...direct, patientId: "x" } }),
    ],
    NOW_MS,
  );
  assert.equal(items.length, 1, "PINADO: direto sem patientId do item é descartado");
  const [i] = items;
  assert.equal(i.kind, "patient");
  assert.equal(i.patientId, "p1");
  assert.equal(i.child, "Direto");
  assert.equal(i.guardian, "Mae");
  assert.equal(i.phone, "+5591900000100");
  assert.equal(i.plan, "Unimed");
  assert.equal(i.group, "agir");
  assert.equal(i.step.kind, "patient_register_guide");
});

test("paciente direto sem plano definido pede para definir o plano", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const [i] = buildFilaItems(
    [qi({ id: "paciente-plano-p1", category: "paciente_aguardando_plano", patientId: "p1", draft: undefined, directPatient: { patientId: "p1", patientName: "D", createdAt: ago(DAY), guardianName: null, guardianPhone: null, planLabel: "A definir", planKnown: false } })],
    NOW_MS,
  );
  assert.equal(i.step.kind, "patient_define_plan");
});

test("adiado = prazo ESTRITAMENTE maior que 7 dias à frente (rascunho e paciente direto)", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const direct = { patientId: "p1", patientName: "D", createdAt: ago(DAY), guardianName: null, guardianPhone: null, planLabel: "A definir", planKnown: false };
  const cases: [string, string | null | undefined, boolean][] = [
    ["sem prazo", null, false],
    ["prazo indefinido", undefined, false],
    ["amanhã", ahead(DAY), false],
    ["exatamente 7 dias", ahead(SEVEN_DAYS), false],
    ["7 dias + 1 ms", ahead(SEVEN_DAYS + 1), true],
    ["fim da fila (30 dias, como a ação 'Deixar para depois' grava)", ahead(30 * DAY), true],
    ["prazo no passado", ago(10 * DAY), false],
  ];
  for (const [name, dueAt, expected] of cases) {
    const [fam] = buildFilaItems([qi({ dueAt })], NOW_MS);
    assert.equal(fam.postponed, expected, `família: ${name}`);
    const [pac] = buildFilaItems([qi({ id: "paciente-plano-p1", category: "paciente_aguardando_plano", patientId: "p1", draft: undefined, directPatient: direct, dueAt })], NOW_MS);
    assert.equal(pac.postponed, expected, `paciente: ${name}`);
  }
});

test("a régua dos 7 dias usa o 'agora' recebido, não o relógio", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const dueAt = ahead(5 * DAY);
  assert.equal(buildFilaItems([qi({ dueAt })], NOW_MS)[0].postponed, false);
  assert.equal(buildFilaItems([qi({ dueAt })], NOW_MS - 3 * DAY)[0].postponed, true);
});

test("atrasado = escalado OU prazo vencido; dono e prazo vêm do item", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const [none] = buildFilaItems([qi()], NOW_MS);
  assert.equal(none.overdue, false);
  assert.equal(none.assignedToId, null);
  assert.equal(none.assignedToName, null);
  const [late] = buildFilaItems([qi({ overdue: true, assignedToId: "u1", assignedToName: "Rita" })], NOW_MS);
  assert.equal(late.overdue, true);
  assert.equal(late.assignedToId, "u1");
  assert.equal(late.assignedToName, "Rita");
  const [esc] = buildFilaItems([qi({ escalatedAt: ago(HOUR), overdue: false })], NOW_MS);
  assert.equal(esc.overdue, true);
  const [direct] = buildFilaItems(
    [qi({ id: "paciente-plano-p1", category: "paciente_aguardando_plano", patientId: "p1", draft: undefined, escalatedAt: ago(HOUR), directPatient: { patientId: "p1", patientName: "D", createdAt: ago(DAY), guardianName: null, guardianPhone: null, planLabel: "A definir", planKnown: false } })],
    NOW_MS,
  );
  assert.equal(direct.overdue, true);
});

test("rascunho vira família: ids mesclados, nome do item (não do rascunho), pipeline e cobranças", async () => {
  const { draftToFilaSource } = await import("@/lib/fila/fila-source");
  const draft = pd({
    id: "d1",
    patientName: "Nome do rascunho",
    mergedDraftIds: ["d1", "d2"],
    pipeline: pipeline({ authorization: "enviada", guideSentAt: "2026-11-20T15:00:00.000Z", returned: { at: "2026-11-21T15:00:00.000Z", reason: "falta CID", byName: "Sup" }, planDeniedAt: "2026-11-22T15:00:00.000Z" }),
    documentRequests: [{ key: "laudo_medico", sentAt: "2026-11-20T15:00:00.000Z" }],
    facts: [{ label: "Responsável", value: "Mae" }],
    pendencies: {
      pills: [
        { key: "laudo", label: "Laudo", group: "documento", state: "faltando", chaseKey: "laudo_medico", blocksAuthorization: true },
        { key: "carteirinha", label: "Carteirinha", group: "documento", state: "ok", chaseKey: "carteirinha", blocksAuthorization: true },
        { key: "doc_responsavel", label: "RG", group: "documento", state: "faltando", chaseKey: "documento_responsavel" },
        { key: "pedido_medico", label: "Pedido", group: "documento", state: "faltando", chaseKey: "laudo_medico", blocksAuthorization: true },
        { key: "email", label: "E-mail", group: "dado", state: "faltando" },
      ],
      hasPlan: false,
      authorizationUnknown: false,
      missingCount: 4,
      summary: "",
    },
  });
  const src = draftToFilaSource(draft as never, { id: "item-1", patientName: "Nome do item", assignedToId: "u1", assignedToName: "Rita", overdue: true, postponed: true });
  assert.equal(src.id, "item-1");
  assert.equal(src.draftId, "d1");
  assert.deepEqual(src.memberDraftIds, ["d1", "d2"]);
  assert.equal(src.patientName, "Nome do item");
  assert.equal(src.sourcePhone, "+5591900000001");
  assert.deepEqual(src.pipeline, {
    authorization: "enviada",
    schedulingEnabledAt: null,
    guideSentAt: "2026-11-20T15:00:00.000Z",
    planDeniedAt: "2026-11-22T15:00:00.000Z",
    planAskedMoreDocsAt: null,
    returned: { reason: "falta CID", byName: "Sup" },
  });
  // Guia enviada: só o que o plano exige segura (laudo e pedido); RG e e-mail não contam, mas o RG vai junto na cobrança.
  assert.equal(src.missingCount, 2);
  assert.deepEqual(src.missingDocs, [
    { key: "laudo_medico", label: "Laudo médico" },
    { key: "documento_responsavel", label: "Doc. do responsável" },
  ]);
  assert.deepEqual(src.documentRequests, [{ key: "laudo_medico", sentAt: "2026-11-20T15:00:00.000Z" }]);
  assert.equal(src.overdue, true);
  assert.equal(src.postponed, true);
});

test("rascunho sem mescla: memberDraftIds é só o próprio; sem devolução, returned é nulo", async () => {
  const { draftToFilaSource } = await import("@/lib/fila/fila-source");
  const src = draftToFilaSource(pd({ id: "solo" }) as never, { id: "i", patientName: "N", assignedToId: null, assignedToName: null, overdue: false, postponed: false });
  assert.deepEqual(src.memberDraftIds, ["solo"]);
  assert.equal(src.pipeline.returned, null);
  assert.deepEqual(src.missingDocs, []);
});

test("ponta a ponta com sortFila: adiado vai ao fim; entre os demais, quem espera há mais tempo primeiro", async () => {
  const { buildFilaItems } = await import("@/lib/fila/fila-source");
  const { sortFila } = await import("@/lib/fila/fila-model-pure");
  const items = buildFilaItems(
    [
      qi({ id: "novo", draft: pd({ id: "novo", createdAt: ago(1 * DAY) }) }),
      qi({ id: "adiado-antigo", dueAt: ahead(30 * DAY), draft: pd({ id: "adiado-antigo", createdAt: ago(20 * DAY) }) }),
      qi({ id: "antigo", draft: pd({ id: "antigo", createdAt: ago(9 * DAY) }) }),
    ],
    NOW_MS,
  );
  assert.deepEqual(sortFila(items).map((i) => i.id), ["antigo", "novo", "adiado-antigo"]);
});

// ---------- loadFila ----------

const CHAT_PHONE = "+5591900000001";

function loaderWorld(spec: WorldSpec, userId: string | null = "u-logado") {
  const world = buildWorld({
    ...spec,
    extra: {
      profiles: (call) =>
        call.terminal === "maybeSingle"
          ? ok(spec.onDuty ?? null)
          : ok([
              { id: "o2", full_name: "Zeca" },
              { id: "o1", full_name: "Ana" },
            ]),
      ...(spec.extra ?? {}),
    },
  });
  world.auth.getUser = async () => ({ data: { user: userId ? { id: userId } : null } });
  return world;
}

async function load(spec: WorldSpec, userId?: string | null) {
  const world = loaderWorld(spec, userId);
  const { loadFila } = await import("@/lib/fila/load-fila");
  return { world, data: await loadFila(world as never) };
}

const guiaPendencia: WorldSpec = {
  patientsAll: [{ id: "g1", full_name: "Guia" }],
  patientInsurance: [{ id: "pi1", patient_id: "g1", insurers: { name: "Unimed" } }],
  activeGuides: [{ id: "ga", patient_insurance_id: "pi1", procedure_code: "A", guide_number: null, sessions_used: 0, sessions_authorized: 40, valid_to: "2026-12-02" }],
};

test("loadFila: só entram itens de Autorizações (lead sem prontuário e paciente direto); pendências de paciente com prontuário ficam fora", async () => {
  const { data } = await load({
    ...guiaPendencia,
    drafts: [
      draftRow({ id: "lead", source_phone: CHAT_PHONE, created_at: "2026-11-10T15:00:00.000Z", extracted: { patient: { full_name: "Lead Sem Prontuario" } } }),
      draftRow({ id: "com-pront", source_phone: "+5591900000002", patient_id: "p7", patients: { full_name: "Com Prontuario", status: "avaliacao" }, created_at: "2026-11-11T15:00:00.000Z" }),
      draftRow({ id: "portal", source: "portal", source_phone: null, created_at: "2026-11-12T15:00:00.000Z" }),
    ],
    directPatients: [{ id: "dir", full_name: "Direto", created_at: "2026-11-05T15:00:00.000Z", evaluated_at: null, first_session_at: null, guardians: [], patient_insurance: [] }],
  });
  assert.deepEqual(data.items.map((i) => [i.id, i.kind]), [["cadastro-ia-lead", "draft"], ["paciente-plano-dir", "patient"]]);
  assert.equal(data.hiddenCount, 0);
});

test("loadFila: devolvido pela Supervisão volta para a Fila mesmo com prontuário", async () => {
  const { data } = await load({
    drafts: [
      draftRow({ id: "devolvido", patient_id: "p7", patients: { full_name: "Com Prontuario", status: "avaliacao" }, returned_to_reception_at: "2026-11-25T15:00:00.000Z", returned_to_reception_reason: "falta guia", status: "validated" }),
    ],
  });
  assert.deepEqual(data.items.map((i) => i.id), ["cadastro-ia-devolvido"]);
  assert.deepEqual(data.items[0].returned, { reason: "falta guia", byName: null });
});

test("loadFila: lead com a conversa toda encerrada e sem guia andando some e é contado em hiddenCount", async () => {
  const { data, world } = await load({
    drafts: [draftRow({ id: "fechado", source_phone: CHAT_PHONE }), draftRow({ id: "aberto", source_phone: "+5591900000002" })],
    conversations: [
      { id: "c1", phone_number: CHAT_PHONE, status: "closed" },
      { id: "c2", phone_number: "+5591900000002", status: "open" },
    ],
  });
  assert.deepEqual(data.items.map((i) => i.id), ["cadastro-ia-aberto"]);
  assert.equal(data.hiddenCount, 1);
  const chatQ = world.calls.filter((c) => c.table === "twilio_conversations" && c.select === "phone_number, status");
  assert.equal(chatQ.length, 1);
});

test("loadFila: chat encerrado mas com guia já enviada continua visível (trabalho real)", async () => {
  const { data } = await load({
    drafts: [draftRow({ id: "enviada", source_phone: CHAT_PHONE, guide_sent_at: "2026-11-20T15:00:00.000Z" })],
    conversations: [{ id: "c1", phone_number: CHAT_PHONE, status: "closed" }],
  });
  assert.deepEqual(data.items.map((i) => i.id), ["cadastro-ia-enviada"]);
  assert.equal(data.hiddenCount, 0);
});

test("loadFila: telefone com uma conversa aberta e uma encerrada não é escondido", async () => {
  const { data } = await load({
    drafts: [draftRow({ id: "misto", source_phone: CHAT_PHONE })],
    conversations: [
      { id: "c1", phone_number: CHAT_PHONE, status: "closed" },
      { id: "c2", phone_number: CHAT_PHONE, status: "open" },
    ],
  });
  assert.equal(data.items.length, 1);
  assert.equal(data.hiddenCount, 0);
});

test("loadFila: sem rascunho com telefone não consulta conversas (só o paciente direto)", async () => {
  const { world, data } = await load({
    directPatients: [{ id: "dir", full_name: "Direto", created_at: "2026-11-05T15:00:00.000Z", evaluated_at: null, first_session_at: null, guardians: [], patient_insurance: [] }],
  });
  assert.equal(data.items.length, 1);
  assert.equal(world.calls.filter((c) => c.table === "twilio_conversations" && c.select === "phone_number, status").length, 0);
});

test("loadFila: responsáveis elegíveis (recepção, supervisor, gestor ativos da clínica) e usuário logado", async () => {
  const { data, world } = await load({}, "u-logado");
  assert.deepEqual(data.owners, [
    { id: "o2", full_name: "Zeca" },
    { id: "o1", full_name: "Ana" },
  ]);
  assert.equal(data.userId, "u-logado");
  const q = world.calls.find((c) => c.table === "profiles" && c.select === "id, full_name" && c.terminal === "all")!;
  assert.ok(world.hasFilter(q, "eq", "clinic_id", CLINIC));
  assert.ok(world.hasFilter(q, "eq", "active", true));
  assert.deepEqual(q.filters.find((f) => f.method === "in")!.args, ["role", ["recepcao", "supervisor", "gestor"]]);
  assert.deepEqual(q.filters.find((f) => f.method === "order")!.args, ["full_name", { ascending: true }]);
});

test("loadFila: sem sessão o userId é nulo; sem responsáveis a lista é vazia", async () => {
  const { loadFila } = await import("@/lib/fila/load-fila");
  const noOwners = buildWorld({ extra: { profiles: () => ({ data: null, error: null }) } });
  noOwners.auth.getUser = async () => ({ data: { user: null } });
  const data = await loadFila(noOwners as never);
  assert.equal(data.userId, null);
  assert.deepEqual(data.owners, []);
  assert.deepEqual(data.items, []);
});

test("loadFila: o 'adiado' vem do prazo gravado (mais de 7 dias à frente) e usa o relógio atual", async () => {
  const { data } = await load({
    drafts: [draftRow({ id: "a", source_phone: "+5591900000011" }), draftRow({ id: "b", source_phone: "+5591900000012" })],
    assignments: [
      { item_id: "cadastro-ia-a", assigned_to: "u1", due_at: ahead(30 * DAY), escalated_at: null, resolved_at: null, profiles: { full_name: "Rita" } },
      { item_id: "cadastro-ia-b", assigned_to: "u1", due_at: ahead(SEVEN_DAYS), escalated_at: null, resolved_at: null, profiles: { full_name: "Rita" } },
    ],
  });
  const by = Object.fromEntries(data.items.map((i) => [i.id, i]));
  assert.equal(by["cadastro-ia-a"].postponed, true);
  assert.equal(by["cadastro-ia-b"].postponed, false);
  assert.equal(by["cadastro-ia-a"].assignedToName, "Rita");
});

test("loadFila: grava dono/prazo dos itens da fila toda (efeito colateral da leitura), inclusive os que depois são descartados", async () => {
  const { world } = await load({ ...guiaPendencia, drafts: [draftRow({ id: "lead", source_phone: CHAT_PHONE })], onDuty: { id: "u9", full_name: "Plantão" } });
  const up = world.callsTo("pending_queue_assignments", "upsert")[0];
  const ids = (up.payload as { item_id: string }[]).map((r) => r.item_id).sort();
  assert.deepEqual(ids, ["cadastro-ia-lead", "guia-vence-ga"]);
});
