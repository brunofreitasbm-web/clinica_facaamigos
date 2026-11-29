// Teste de caracterização dos rascunhos do WhatsApp em lib/reception-queue.ts:
// getPendingRegistrationDrafts, getSingleRegistrationDraft e getConsolidatedRegistrationDraft,
// incluindo a REGRA 3 do AGENTS.md (rascunho duplicado não gera processo paralelo).
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildWorld, draftRow, fileRow, ago, NOW_MS, HOUR, type WorldSpec } from "./helpers/fila-fixtures.ts";
import { createFakeSupabase, fail, ok, type FakeSupabase } from "./helpers/fila-fake-supabase.ts";

const CLINIC = "c0000000-0000-0000-0000-000000000001";

let admin: FakeSupabase;
let adminCreated = 0;
let afterResponseRuns: string[] = [];
let afterResponseAvailable = true;

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  admin = createFakeSupabase();
  adminCreated = 0;
  afterResponseRuns = [];
  afterResponseAvailable = true;
  mock.module("@/lib/supabase/admin", {
    namedExports: {
      createAdminClient: () => {
        adminCreated += 1;
        return admin;
      },
    },
  });
  mock.module("@/lib/after-response", {
    namedExports: {
      runAfterResponse: (label: string, task: () => Promise<unknown>) => {
        if (!afterResponseAvailable) return false;
        afterResponseRuns.push(label);
        void task();
        return true;
      },
    },
  });
});
afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

// A gravação da mesclagem roda depois do retorno (import dinâmico + promessas): espera de verdade.
const flush = () => new Promise((r) => setTimeout(r, 40));

async function pending(spec: WorldSpec, opts?: { onlyIds?: string[]; persistMerge?: boolean }) {
  const world = buildWorld(spec);
  const mod = await import("@/lib/reception-queue");
  const drafts = await mod.getPendingRegistrationDrafts(world as never, CLINIC, opts);
  await flush();
  return { world, drafts, mod };
}

const ARTHUR = "Arthur Miguel Souza";
const PHONE = "+5591900000001";

test("fila inteira: só leads ativos da clínica, do mais antigo ao mais novo", async () => {
  const { world } = await pending({ drafts: [draftRow()] });
  const call = world.calls.find((c) => c.table === "registration_drafts" && (c.select ?? "").startsWith("id, patient_id"))!;
  assert.ok(world.hasFilter(call, "eq", "clinic_id", CLINIC));
  assert.ok(world.hasFilter(call, "neq", "status", "rejected"));
  assert.ok(
    world.hasFilter(call, "or", "status.in.(pending,processing,extracted),returned_to_reception_at.not.is.null"),
    "validado já habilitado sai da fila; validado devolvido pela Supervisão volta",
  );
  assert.deepEqual(call.filters.find((f) => f.method === "order")!.args, ["created_at", { ascending: true }]);
  assert.equal(call.filters.some((f) => f.method === "in" && f.args[0] === "id"), false);
});

test("por ids (detalhe): lê exatamente os ids, inclusive rejeitados por mescla, sem o filtro de ativos", async () => {
  const { world, drafts } = await pending({ drafts: [draftRow({ id: "a", status: "rejected" }), draftRow({ id: "b" }), draftRow({ id: "c" })] }, { onlyIds: ["a", "b"] });
  const call = world.calls.find((c) => c.table === "registration_drafts" && (c.select ?? "").startsWith("id, patient_id"))!;
  assert.deepEqual(call.filters.find((f) => f.method === "in")!.args, ["id", ["a", "b"]]);
  assert.equal(call.filters.some((f) => f.method === "neq" || f.method === "or"), false);
  assert.deepEqual(drafts.map((d) => d.id).sort(), ["a", "b"]);
});

test("por ids vazio: devolve vazio sem consultar o banco", async () => {
  const { world, drafts } = await pending({ drafts: [draftRow()] }, { onlyIds: [] });
  assert.deepEqual(drafts, []);
  assert.equal(world.calls.length, 0);
});

test("linha do tempo: autorizada > dispensada > guia enviada > pendente; cadastro conferido exige paciente", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({ id: "aut", source_phone: "+5591900000011", plan_authorized_at: "2026-11-20T15:00:00.000Z", authorization_waived: true, guide_sent_at: "2026-11-19T15:00:00.000Z" }),
      draftRow({ id: "disp", source_phone: "+5591900000012", authorization_waived: true, guide_sent_at: "2026-11-19T15:00:00.000Z" }),
      draftRow({ id: "env", source_phone: "+5591900000013", guide_sent_at: "2026-11-19T15:00:00.000Z" }),
      draftRow({ id: "pen", source_phone: "+5591900000014" }),
      draftRow({ id: "val-sem", source_phone: "+5591900000015", status: "validated" }),
      draftRow({ id: "val-com", source_phone: "+5591900000016", status: "validated", patient_id: "p9", patients: { full_name: "Zed Quimera Tal", status: "avaliacao" } }),
    ],
  });
  const by = Object.fromEntries(drafts.map((d) => [d.id, d]));
  assert.equal(by["aut"].pipeline.authorization, "autorizada");
  assert.equal(by["disp"].pipeline.authorization, "dispensada");
  assert.equal(by["env"].pipeline.authorization, "enviada");
  assert.equal(by["pen"].pipeline.authorization, "pendente");
  assert.equal(by["val-sem"].pipeline.registered, false);
  assert.equal(by["val-com"].pipeline.registered, true);
  assert.equal(by["val-com"].patientStatus, "avaliacao");
  assert.equal(by["pen"].patientStatus, null);
});

test("linha do tempo: dados da guia, devolução da Supervisão, resposta do plano e quem enviou/autorizou", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({
        id: "d",
        guide_sent_at: "2026-11-19T15:00:00.000Z",
        sent_by: [{ full_name: "Rita" }],
        plan_authorized_at: "2026-11-20T15:00:00.000Z",
        authorized_by: { full_name: "Paulo" },
        authorized_guide: { guide_number: " 123 ", procedure_code: "50000", sessions_authorized: "20", valid_to: "2027-01-01", procedures: [{ code: "A", description: " Fono ", quantity: 10 }, { code: "", quantity: 1 }, { code: "B", quantity: 0 }, null] },
        authorization_id: "auth-1",
        scheduling_enabled_at: "2026-11-21T15:00:00.000Z",
        returned_to_reception_at: "2026-11-22T15:00:00.000Z",
        returned_to_reception_reason: null,
        returned_by: [{ full_name: "Sup" }],
        plan_denied_at: "2026-11-18T15:00:00.000Z",
        plan_more_docs_at: "2026-11-17T15:00:00.000Z",
        extracted: { authorization: { guide_number: "G-9", sessions_authorized: 0, valid_from: "  " } },
      }),
    ],
  });
  const p = drafts[0].pipeline;
  assert.equal(p.guideSentByName, "Rita");
  assert.equal(p.authorizedByName, "Paulo");
  assert.equal(p.authorizationId, "auth-1");
  assert.equal(p.schedulingEnabledAt, "2026-11-21T15:00:00.000Z");
  assert.deepEqual(p.returned, { at: "2026-11-22T15:00:00.000Z", reason: "", byName: "Sup" });
  assert.equal(p.planDeniedAt, "2026-11-18T15:00:00.000Z");
  assert.equal(p.planAskedMoreDocsAt, "2026-11-17T15:00:00.000Z");
  assert.deepEqual(p.authorizedGuide, {
    guide_number: "123",
    procedure_code: "50000",
    sessions_authorized: 20,
    valid_from: null,
    valid_to: "2027-01-01",
    authorization_password: null,
    password_valid_until: null,
    procedures: [{ code: "A", description: "Fono", quantity: 10 }],
  });
  assert.deepEqual(p.suggestedGuide, {
    guide_number: "G-9",
    procedure_code: null,
    sessions_authorized: null,
    valid_from: null,
    valid_to: null,
    authorization_password: null,
    password_valid_until: null,
    procedures: [],
  });
});

test("PINADO: guia sugerida de extração com bloco 'authorization' vazio vira objeto só de nulos (procedures [] conta como valor); sem o bloco é nulo", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({ id: "vazio", source_phone: "+5591900000051", extracted: { authorization: { guide_number: "", sessions_authorized: null } } }),
      draftRow({ id: "sem-bloco", source_phone: "+5591900000052", extracted: { patient: { full_name: "X" } } }),
    ],
  });
  const by = Object.fromEntries(drafts.map((d) => [d.id, d.pipeline]));
  assert.deepEqual(by["vazio"].suggestedGuide, {
    guide_number: null,
    procedure_code: null,
    sessions_authorized: null,
    valid_from: null,
    valid_to: null,
    authorization_password: null,
    password_valid_until: null,
    procedures: [],
  });
  assert.equal(by["sem-bloco"].suggestedGuide, null);
  assert.equal(by["vazio"].authorizedGuide, null);
});

test("nome do paciente: vínculo > leitura da IA > resposta do bot > nulo", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({ id: "vinculo", source_phone: "+5591900000021", patients: { full_name: "Do Vinculo", status: "avaliacao" }, extracted: { patient: { full_name: "Da IA" } } }),
      draftRow({ id: "ia", source_phone: "+5591900000022", extracted: { patient: { full_name: "  Da IA  " } } }),
      draftRow({ id: "bot", source_phone: "+5591900000023" }),
      draftRow({ id: "nada", source_phone: "+5591900000024" }),
    ],
    bot: { bot: { child_name: " Do Bot " }, ia: { child_name: "Do Bot" } },
  });
  const by = Object.fromEntries(drafts.map((d) => [d.id, d.patientName]));
  assert.deepEqual(by, { vinculo: "Do Vinculo", ia: "Da IA", bot: "Do Bot", nada: null });
});

test("dados já lidos: rótulos na ordem fixa, vazios pulados e terapias desejadas no fim", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({
        extracted: {
          patient: { full_name: "Ana Souza", birth_date: "2020-01-02", cpf: "", cid: null },
          guardian: { full_name: "Mae", phone: 5591 },
          insurance: { insurer_name: "Unimed" },
        },
      }),
    ],
    bot: { d1: { therapies_labels: ["Fonoaudiologia", "Terapia Ocupacional"], child_name: "Ana Souza" } },
  });
  assert.deepEqual(drafts[0].facts, [
    { label: "Criança", value: "Ana Souza" },
    { label: "Nascimento", value: "2020-01-02" },
    { label: "Responsável", value: "Mae" },
    { label: "Telefone", value: "5591" },
    { label: "Plano de saúde", value: "Unimed" },
    { label: "Terapias desejadas", value: "Fonoaudiologia, Terapia Ocupacional" },
  ]);
});

test("arquivos: ordem de chegada e nome padrão 'arquivo'", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({
        registration_draft_files: [
          fileRow({ id: "f2", original_name: null, created_at: "2026-11-21T15:00:00.000Z", detected_type: null }),
          fileRow({ id: "f1", original_name: "laudo.pdf", created_at: "2026-11-20T15:00:00.000Z" }),
        ],
      }),
    ],
  });
  assert.deepEqual(drafts[0].files, [
    { id: "f1", name: "laudo.pdf", mimeType: "application/pdf", detectedType: "laudo_medico" },
    { id: "f2", name: "arquivo", mimeType: "application/pdf", detectedType: null },
  ]);
});

test("candidatura a emprego não é lead de paciente: fica fora; com dados do bot continua", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({ id: "cv", source_phone: "+5591900000031", guardian_message: "Boa tarde, segue meu currículo para a vaga de recepcionista" }),
      draftRow({ id: "cv-bot", source_phone: "+5591900000032", guardian_message: "Segue meu currículo" }),
      draftRow({ id: "familia", source_phone: "+5591900000033", guardian_message: "Quero marcar avaliação para meu filho" }),
    ],
    bot: { "cv-bot": { child_name: "Criança Real Silva" } },
  });
  assert.deepEqual(drafts.map((d) => d.id).sort(), ["cv-bot", "familia"]);
});

test("conversa: últimas 12 mensagens do telefone em ordem cronológica, sem as sem data e sem conversa conhecida", async () => {
  const msgs = Array.from({ length: 15 }, (_, i) => 15 - i).map((n) => ({
    conversation_id: "cv1",
    direction: n % 2 ? "inbound" : "outbound",
    body: `m${n}`,
    media_url: n === 15 ? "http://x/y.jpg" : null,
    sent_at: new Date(NOW_MS - (16 - n) * HOUR).toISOString(),
    template_key: null,
  }));
  const { drafts, world } = await pending({
    drafts: [draftRow({ source_phone: PHONE })],
    conversations: [{ id: "cv1", phone_number: PHONE }],
    messages: [
      { conversation_id: "cv1", direction: "inbound", body: "sem data", media_url: null, sent_at: null, template_key: null },
      { conversation_id: null, direction: "inbound", body: "sem conversa", media_url: null, sent_at: ago(HOUR), template_key: null },
      { conversation_id: "outra", direction: "inbound", body: "conversa desconhecida", media_url: null, sent_at: ago(HOUR), template_key: null },
      ...msgs,
    ],
  });
  const m = drafts[0].messages;
  assert.equal(m.length, 12);
  assert.deepEqual(m.map((x) => x.body), ["m4", "m5", "m6", "m7", "m8", "m9", "m10", "m11", "m12", "m13", "m14", "m15"]);
  assert.equal(m[11].hasMedia, true);
  assert.equal(m[11].direction, "inbound");
  assert.equal(m[10].direction, "outbound");
  const q = world.calls.find((c) => c.table === "messages" && (c.select ?? "").startsWith("conversation_id, direction"))!;
  assert.deepEqual(q.filters.find((f) => f.method === "limit")!.args, [12]);
  assert.deepEqual(q.filters.find((f) => f.method === "order")!.args, ["sent_at", { ascending: false }]);
});

test("conversa: direção desconhecida vira 'outbound' e corpo nulo vira vazio", async () => {
  const { drafts } = await pending({
    drafts: [draftRow({ source_phone: PHONE })],
    conversations: [{ id: "cv1", phone_number: PHONE }],
    messages: [{ conversation_id: "cv1", direction: "sistema", body: null, media_url: null, sent_at: ago(HOUR), template_key: null }],
  });
  assert.deepEqual(drafts[0].messages, [{ direction: "outbound", body: "", sentAt: ago(HOUR), hasMedia: false }]);
});

test("cobranças de documento já enviadas: a mais recente de cada tipo, ignorando chave desconhecida", async () => {
  const { drafts, world } = await pending({
    drafts: [draftRow({ source_phone: PHONE })],
    conversations: [{ id: "cv1", phone_number: PHONE }],
    messages: [
      { conversation_id: "cv1", direction: "outbound", body: "", media_url: null, sent_at: "2026-11-25T15:00:00.000Z", template_key: "documento_pendente:laudo_medico" },
      { conversation_id: "cv1", direction: "outbound", body: "", media_url: null, sent_at: "2026-11-24T15:00:00.000Z", template_key: "documento_pendente:laudo_medico" },
      { conversation_id: "cv1", direction: "outbound", body: "", media_url: null, sent_at: "2026-11-23T15:00:00.000Z", template_key: "documento_pendente:carteirinha" },
      { conversation_id: "cv1", direction: "outbound", body: "", media_url: null, sent_at: "2026-11-22T15:00:00.000Z", template_key: "documento_pendente:inexistente" },
    ],
  });
  assert.deepEqual(drafts[0].documentRequests, [
    { key: "laudo_medico", sentAt: "2026-11-25T15:00:00.000Z" },
    { key: "carteirinha", sentAt: "2026-11-23T15:00:00.000Z" },
  ]);
  const q = world.calls.find((c) => c.table === "messages" && c.select === "conversation_id, template_key, sent_at")!;
  assert.ok(world.hasFilter(q, "like", "template_key", "documento_pendente:%"));
});

test("sem telefone no rascunho: não consulta conversas nem mensagens", async () => {
  const { world, drafts } = await pending({ drafts: [draftRow({ source_phone: null })] });
  assert.equal(world.callsTo("twilio_conversations").length, 0);
  assert.equal(world.callsTo("messages").length, 0);
  assert.deepEqual(drafts[0].messages, []);
});

const completeBot = { is_private: true, child_name: "Criança Completa Tal", child_birth_date: "2020-01-01", guardian_name: "Mae Completa", guardian_cpf: "12345678909", guardian_email: "m@x.com" };

test("partição estável: quem não tem mais nada faltando sobe; cada grupo segue o mais antigo primeiro", async () => {
  const { drafts } = await pending({
    drafts: [
      draftRow({ id: "falta-1", source_phone: "+5591900000041", created_at: "2026-11-01T15:00:00.000Z" }),
      draftRow({ id: "pronto-1", source_phone: "+5591900000042", created_at: "2026-11-05T15:00:00.000Z", registration_draft_files: [fileRow({ detected_type: "documento_responsavel" })] }),
      draftRow({ id: "falta-2", source_phone: "+5591900000043", created_at: "2026-11-10T15:00:00.000Z" }),
      draftRow({ id: "pronto-2", source_phone: "+5591900000044", created_at: "2026-11-15T15:00:00.000Z", registration_draft_files: [fileRow({ id: "f9", detected_type: "documento_responsavel" })] }),
    ],
    bot: { "pronto-1": { ...completeBot, child_name: "Primeira Crianca Pronta" }, "pronto-2": { ...completeBot, child_name: "Segunda Menina Pronta", guardian_name: "Outra Mae" } },
  });
  assert.deepEqual(drafts.map((d) => [d.id, d.pendencies.missingCount === 0]), [
    ["pronto-1", true],
    ["pronto-2", true],
    ["falta-1", false],
    ["falta-2", false],
  ]);
});

test("erro de leitura de rascunhos: loga código e mensagem e devolve vazio (o usuário vê fila sem rascunhos)", async () => {
  const errors: unknown[][] = [];
  mock.method(console, "error", (...args: unknown[]) => errors.push(args));
  const { drafts } = await pending({ extra: { registration_drafts: () => fail("falha geral", "XX000") } });
  assert.deepEqual(drafts, []);
  assert.deepEqual(errors[0], ["getPendingRegistrationDrafts: erro ao ler registration_drafts", "XX000", "falha geral"]);
});

test("migration das colunas do plano pendente: relê sem plan_denied_at/plan_more_docs_at e preenche nulos", async () => {
  const errors: unknown[][] = [];
  mock.method(console, "error", (...args: unknown[]) => errors.push(args));
  const selects: string[] = [];
  const { drafts } = await pending({
    extra: {
      registration_drafts: (call) => {
        const s = call.select ?? "";
        if (!s.startsWith("id, patient_id")) return ok([]);
        selects.push(s);
        if (s.includes("plan_denied_at")) return fail('column "plan_denied_at" does not exist', "42703");
        return ok([draftRow({ id: "legado" })]);
      },
    },
  });
  assert.equal(selects.length, 2);
  assert.ok(selects[0].includes("plan_denied_at") && selects[0].includes("plan_more_docs_at"));
  assert.ok(!selects[1].includes("plan_denied_at") && !selects[1].includes("plan_more_docs_at"));
  assert.equal(drafts[0].pipeline.planDeniedAt, null);
  assert.equal(drafts[0].pipeline.planAskedMoreDocsAt, null);
  assert.deepEqual(errors, []);
});

test("migration pendente E a releitura também falha: loga o erro da releitura e devolve vazio", async () => {
  const errors: unknown[][] = [];
  mock.method(console, "error", (...args: unknown[]) => errors.push(args));
  const { drafts } = await pending({
    extra: {
      registration_drafts: (call) => {
        const s = call.select ?? "";
        if (!s.startsWith("id, patient_id")) return ok([]);
        return s.includes("plan_denied_at") ? fail("plan_denied_at", "42703") : fail("sem acesso", "42501");
      },
    },
  });
  assert.deepEqual(drafts, []);
  assert.deepEqual(errors[0], ["getPendingRegistrationDrafts: erro ao ler registration_drafts", "42501", "sem acesso"]);
});

// ---------- REGRA 3: duplicidade ----------

const validated = (over: Record<string, unknown> = {}) =>
  draftRow({
    id: "d-main",
    patient_id: "p1",
    status: "validated",
    source_phone: PHONE,
    patients: { full_name: ARTHUR, status: "avaliacao" },
    plan_authorized_at: "2026-11-20T15:00:00.000Z",
    authorized_guide: { guide_number: "777", sessions_authorized: 20 },
    scheduling_enabled_at: "2026-11-21T15:00:00.000Z",
    guide_sent_at: "2026-11-19T15:00:00.000Z",
    created_at: "2026-11-10T15:00:00.000Z",
    ...over,
  });
const orphan = (over: Record<string, unknown> = {}) =>
  draftRow({
    id: "d-dup",
    patient_id: null,
    status: "extracted",
    source_phone: PHONE,
    extracted: { patient: { full_name: ARTHUR } },
    created_at: "2026-11-26T15:00:00.000Z",
    registration_draft_files: [fileRow({ id: "f-dup", detected_type: "carteirinha" })],
    ...over,
  });

test("REGRA 3: rascunho órfão duplicado de paciente já validado é mesclado no oficial (um único item, guia e agendamento preservados)", async () => {
  const { drafts } = await pending({ drafts: [validated(), orphan()] });
  assert.equal(drafts.length, 1, "um processo só, não dois");
  const d = drafts[0];
  assert.equal(d.id, "d-main");
  assert.equal(d.patientId, "p1");
  assert.equal(d.mergedDraftsCount, 2);
  assert.deepEqual(d.mergedDraftIds, ["d-main", "d-dup"]);
  assert.equal(d.pipeline.authorization, "autorizada");
  assert.equal(d.pipeline.schedulingEnabledAt, "2026-11-21T15:00:00.000Z");
  assert.equal(d.pipeline.registered, true);
  assert.deepEqual(d.files.map((f) => f.id), ["f-dup"], "arquivos do duplicado passam para o oficial");
});

test("REGRA 3: a mesclagem rejeita o duplicado com motivo explícito, move os arquivos e atualiza o oficial (nessa ordem)", async () => {
  await pending({ drafts: [validated(), orphan()] });
  assert.deepEqual(afterResponseRuns, ["draft-merge"]);
  assert.equal(adminCreated, 1);
  const writes = admin.calls.map((c) => `${c.table}:${c.op}`);
  assert.deepEqual(writes, ["registration_draft_files:update", "registration_drafts:update", "registration_drafts:update"]);
  const [files, reject, primary] = admin.calls;
  assert.deepEqual(files.payload, { draft_id: "d-main" });
  assert.deepEqual(files.filters[0], { method: "in", args: ["draft_id", ["d-dup"]] });
  assert.deepEqual(reject.payload, { status: "rejected", reject_reason: "Mesclado com rascunho d-main" });
  assert.deepEqual(reject.filters[0], { method: "in", args: ["id", ["d-dup"]] });
  const payload = primary.payload as Record<string, unknown>;
  assert.deepEqual(Object.keys(payload).sort(), ["bot_collected", "extracted", "guardian_message"].concat("patient_id").sort());
  assert.equal(payload.patient_id, "p1");
  assert.deepEqual(primary.filters[0], { method: "eq", args: ["id", "d-main"] });
});

test("REGRA 3: 1ª avaliação já habilitada continua habilitada e autorizada, em memória, depois de chegar um rascunho novo do mesmo caso", async () => {
  const habilitado = validated({ id: "d-hab", patient_id: null, patients: null, extracted: { patient: { full_name: ARTHUR } }, status: "extracted" });
  const { drafts } = await pending({ drafts: [habilitado, orphan({ id: "d-novo", created_at: "2026-11-27T10:00:00.000Z" })] });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].id, "d-novo", "o principal é quem tem mais arquivos/dados, não quem já estava habilitado");
  assert.deepEqual(drafts[0].mergedDraftIds, ["d-novo", "d-hab"]);
  assert.equal(drafts[0].pipeline.schedulingEnabledAt, "2026-11-21T15:00:00.000Z");
  assert.equal(drafts[0].pipeline.authorization, "autorizada");
  const reject = admin.calls.find((c) => c.table === "registration_drafts" && (c.payload as { status?: string })?.status === "rejected")!;
  assert.deepEqual(reject.filters[0].args, ["id", ["d-hab"]]);
});

test("PINADO (risco da regra 3): a mesclagem gravada NÃO copia habilitação, autorização nem guia para o rascunho principal — se o principal for o novo, o oficial rejeitado leva essas marcas embora", async () => {
  const habilitado = validated({ id: "d-hab", patient_id: null, patients: null, extracted: { patient: { full_name: ARTHUR } }, status: "extracted" });
  await pending({ drafts: [habilitado, orphan({ id: "d-novo", created_at: "2026-11-27T10:00:00.000Z" })] });
  const primary = admin.calls.find((c) => c.table === "registration_drafts" && (c.filters[0]?.method === "eq"))!;
  assert.deepEqual(primary.filters[0].args, ["id", "d-novo"]);
  const keys = Object.keys(primary.payload as object);
  for (const lost of ["scheduling_enabled_at", "plan_authorized_at", "guide_sent_at", "authorized_guide", "authorization_id"]) {
    assert.equal(keys.includes(lost), false, `${lost} não é gravado no principal`);
  }
});

test("REGRA 3: oferta de agendamento em andamento (habilitado) + duplicado na fila: o item único fica como 'concluído' no modelo, nunca volta a 'aguardando envio de guia'", async () => {
  const { drafts } = await pending({ drafts: [validated({ returned_to_reception_at: null }), orphan({ id: "d-dup2" })] });
  assert.equal(drafts[0].pipeline.guideSentAt, "2026-11-19T15:00:00.000Z");
  assert.equal(drafts[0].pipeline.authorization, "autorizada");
  assert.notEqual(drafts[0].pipeline.schedulingEnabledAt, null);
});

test("REGRA 3: mesclagem em leitura pura (persistMerge:false) consolida em memória e NÃO grava nem cria cliente admin", async () => {
  const { drafts } = await pending({ drafts: [validated(), orphan()] }, { persistMerge: false });
  assert.equal(drafts.length, 1);
  assert.equal(adminCreated, 0);
  assert.equal(admin.calls.length, 0);
  assert.deepEqual(afterResponseRuns, []);
});

test("REGRA 3: sem contexto de requisição (runAfterResponse devolve false) a mesclagem grava na hora", async () => {
  afterResponseAvailable = false;
  await pending({ drafts: [validated(), orphan()] });
  assert.deepEqual(afterResponseRuns, []);
  assert.equal(admin.calls.length, 3);
});

test("REGRA 3: irmão com nome conflitante no mesmo WhatsApp NÃO é mesclado (continua processo separado, de propósito)", async () => {
  const { drafts } = await pending({ drafts: [validated(), orphan({ id: "d-irmao", extracted: { patient: { full_name: "Pedro Henrique Souza" } } })] });
  assert.equal(drafts.length, 2);
  assert.equal(admin.calls.length, 0);
});

test("PINADO: duplicado sem nome, sem CPF e de outro telefone não é detectado — vira segundo item em paralelo (a mescla só vê nome/telefone/CPF/carteirinha)", async () => {
  const { drafts } = await pending({ drafts: [validated(), orphan({ id: "d-anonimo", source_phone: "+5511988887777", extracted: null, registration_draft_files: [] })] });
  assert.deepEqual(drafts.map((d) => d.id).sort(), ["d-anonimo", "d-main"]);
});

test("mescla de várias conversas: contagem no resumo e ids do principal primeiro", async () => {
  const { drafts } = await pending({
    drafts: [orphan({ id: "x1", created_at: "2026-11-20T15:00:00.000Z" }), orphan({ id: "x2", created_at: "2026-11-21T15:00:00.000Z", source_phone: "+5591900000002" }), orphan({ id: "x3", created_at: "2026-11-22T15:00:00.000Z", source_phone: "+5591900000003" })],
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].mergedDraftsCount, 3);
  assert.equal(drafts[0].mergedDraftIds?.length, 3);
  assert.equal(drafts[0].mergedDraftIds?.[0], drafts[0].id);
});

// ---------- getSingleRegistrationDraft ----------

test("rascunho avulso: lê pelo id, mapeia como na fila e não consulta a fila inteira", async () => {
  const world = buildWorld({
    drafts: [draftRow({ id: "solo", patient_id: "p5", patients: [{ full_name: "Solo Da Silva", status: "avaliacao" }], source_phone: PHONE, guide_sent_at: "2026-11-19T15:00:00.000Z" })],
    conversations: [{ id: "cv1", phone_number: PHONE }],
    messages: [{ conversation_id: "cv1", direction: "inbound", body: "oi", media_url: null, sent_at: ago(HOUR), template_key: null }],
  });
  const mod = await import("@/lib/reception-queue");
  const d = await mod.getSingleRegistrationDraft(world as never, "solo", CLINIC);
  assert.equal(d?.id, "solo");
  assert.equal(d?.patientName, "Solo Da Silva");
  assert.equal(d?.pipeline.authorization, "enviada");
  assert.equal(d?.messages.length, 1);
  const call = world.calls.find((c) => c.table === "registration_drafts" && (c.select ?? "").startsWith("id, patient_id"))!;
  assert.ok(world.hasFilter(call, "eq", "id", "solo"));
  assert.equal(call.terminal, "maybeSingle");
  assert.equal(call.filters.some((f) => f.method === "eq" && f.args[0] === "clinic_id"), false, "PINADO: o rascunho avulso não filtra por clínica");
});

test("rascunho avulso inexistente: null sem consultar conversa nem pendências", async () => {
  const world = buildWorld({ drafts: [] });
  const mod = await import("@/lib/reception-queue");
  assert.equal(await mod.getSingleRegistrationDraft(world as never, "nada", CLINIC), null);
  assert.equal(world.callsTo("messages").length, 0);
  assert.equal(world.callsTo("twilio_conversations").length, 0);
});

test("rascunho avulso: erro genérico loga e devolve null; migration pendente relê sem as colunas do plano", async () => {
  const errors: unknown[][] = [];
  mock.method(console, "error", (...args: unknown[]) => errors.push(args));
  const mod = await import("@/lib/reception-queue");

  const broken = buildWorld({ extra: { registration_drafts: () => fail("caiu", "XX000") } });
  assert.equal(await mod.getSingleRegistrationDraft(broken as never, "x", CLINIC), null);
  assert.deepEqual(errors[0], ["getSingleRegistrationDraft: erro ao ler registration_drafts", "XX000", "caiu"]);

  const legacy = buildWorld({
    extra: {
      registration_drafts: (call) =>
        (call.select ?? "").includes("plan_denied_at") ? fail("plan_denied_at", "42703") : ok((call.select ?? "").startsWith("id, patient_id") ? draftRow({ id: "leg" }) : []),
    },
  });
  const d = await mod.getSingleRegistrationDraft(legacy as never, "leg", CLINIC);
  assert.equal(d?.id, "leg");
  assert.equal(d?.pipeline.planDeniedAt, null);
  assert.equal(d?.pipeline.planAskedMoreDocsAt, null);

  const legacyFails = buildWorld({
    extra: { registration_drafts: (call) => ((call.select ?? "").includes("plan_denied_at") ? fail("plan_denied_at", "42703") : fail("sem acesso", "42501")) },
  });
  assert.equal(await mod.getSingleRegistrationDraft(legacyFails as never, "z", CLINIC), null);
  assert.deepEqual(errors[1], ["getSingleRegistrationDraft: erro ao ler registration_drafts", "42501", "sem acesso"]);
});

// ---------- getConsolidatedRegistrationDraft ----------

test("detalhe consolidado: mesmo caso da lista (mesclado), leitura pura que não grava", async () => {
  const world = buildWorld({ drafts: [validated(), orphan({ status: "rejected" })] });
  const mod = await import("@/lib/reception-queue");
  const d = await mod.getConsolidatedRegistrationDraft(world as never, "d-main", ["d-main", "d-dup"], CLINIC);
  await flush();
  assert.equal(d?.id, "d-main");
  assert.equal(d?.mergedDraftsCount, 2);
  assert.equal(adminCreated, 0);
  assert.equal(admin.calls.length, 0);
});

test("detalhe consolidado: id que foi mesclado em outro cai no rascunho avulso (sem a mescla)", async () => {
  const world = buildWorld({ drafts: [validated(), orphan({ status: "rejected" })] });
  const mod = await import("@/lib/reception-queue");
  const d = await mod.getConsolidatedRegistrationDraft(world as never, "d-dup", ["d-main", "d-dup"], CLINIC);
  assert.equal(d?.id, "d-dup");
  assert.equal(d?.mergedDraftsCount, undefined);
});

test("detalhe consolidado: sem o caso na lista e sem rascunho avulso devolve null", async () => {
  const world = buildWorld({ drafts: [] });
  const mod = await import("@/lib/reception-queue");
  assert.equal(await mod.getConsolidatedRegistrationDraft(world as never, "fantasma", ["fantasma"], CLINIC), null);
});

test("detalhe consolidado: sem clinicId usa a clínica padrão", async () => {
  const world = buildWorld({ drafts: [draftRow({ id: "a" })] });
  const mod = await import("@/lib/reception-queue");
  await mod.getConsolidatedRegistrationDraft(world as never, "a", ["a"]);
  const call = world.calls.find((c) => c.table === "registration_drafts" && (c.select ?? "").startsWith("id, patient_id"))!;
  assert.ok(world.hasFilter(call, "eq", "clinic_id", CLINIC));
});

test("getPendingFamilyDocuments e parseGuideProcedures", async () => {
  const mod = await import("@/lib/reception-queue");
  const world = buildWorld({
    extra: {
      documents: () =>
        ok([
          { id: "d1", note: "foto", uploaded_at: "2026-11-20T15:00:00.000Z", patients: { id: "p1", full_name: "Ana", clinic_id: CLINIC } },
          { id: "d2", note: null, uploaded_at: "2026-11-21T15:00:00.000Z", patients: null },
        ]),
    },
  });
  assert.deepEqual(await mod.getPendingFamilyDocuments(world as never, CLINIC), [
    { id: "d1", patientId: "p1", patientName: "Ana", note: "foto", uploadedAt: "2026-11-20T15:00:00.000Z" },
    { id: "d2", patientId: "", patientName: "—", note: null, uploadedAt: "2026-11-21T15:00:00.000Z" },
  ]);
  const call = world.callsTo("documents")[0];
  assert.ok(world.hasFilter(call, "eq", "category", "familia_envio"));
  assert.ok(world.hasFilter(call, "is", "reviewed_at", null));
  assert.deepEqual(mod.parseGuideProcedures("x"), []);
  assert.deepEqual(mod.parseGuideProcedures([{ code: " C1 ", description: 5, quantity: "3" }]), [{ code: "C1", description: "", quantity: 3 }]);
});
