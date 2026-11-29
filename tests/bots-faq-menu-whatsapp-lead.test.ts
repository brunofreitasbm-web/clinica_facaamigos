// Teste de caracterização de lib/whatsapp-lead.ts: criação/vínculo do paciente-lead
// pelo telefone, documentos do lead (storage + tabela documents), arquivos
// pendentes, enriquecimento por IA e promoção de rascunho. Trava o comportamento
// de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, withConsoleCapture, type FakeDb, type DbCall } from "./helpers/bots-faq-menu-fake-db.ts";

const realIngest = await import("@/lib/registration-drafts-ingest");
const realExtraction = await import("@/lib/document-extraction");

type Downloaded = { buffer: Buffer; mime: string; sha256: string } | null;

const state = {
  db: createFakeDb() as FakeDb,
  throwOnAdmin: false,
  downloads: new Map<string, Downloaded>(),
  merged: [] as string[],
  survivor: null as string | null,
  extraction: (_files: unknown, _names: string[]): unknown => ({ success: false, error: "sem IA" }),
  extractCalls: [] as Array<{ files: Array<{ mimeType: string; index: number }>; insurerNames: string[] }>,
};

mock.module("@/lib/supabase/admin", {
  namedExports: {
    createAdminClient: () => {
      if (state.throwOnAdmin) throw new Error("admin quebrou");
      return state.db.client;
    },
  },
});
mock.module("@/lib/registration-drafts-ingest", {
  namedExports: { ...realIngest, downloadTwilioMedia: async (url: string) => state.downloads.get(url) ?? null },
});
mock.module("@/lib/document-extraction", {
  namedExports: {
    ...realExtraction,
    extractRegistrationFromFiles: async (files: Array<{ mimeType: string; index: number }>, names: string[]) => {
      state.extractCalls.push({ files: files.map((f) => ({ mimeType: f.mimeType, index: f.index })), insurerNames: names });
      return state.extraction(files, names);
    },
  },
});
mock.module("@/lib/patient-merge", {
  namedExports: {
    mergeDuplicatesOf: async (id: string) => {
      state.merged.push(id);
      return state.survivor ?? id;
    },
  },
});

const lead = await import("@/lib/whatsapp-lead");

beforeEach(() => {
  state.db = createFakeDb();
  state.throwOnAdmin = false;
  state.downloads = new Map();
  state.merged = [];
  state.survivor = null;
  state.extraction = () => ({ success: false, error: "sem IA" });
  state.extractCalls = [];
  delete process.env.GEMINI_API_KEY;
});
after(() => mock.reset());

const PHONE = "+5591988887777";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const GARBAGE = Buffer.from("isto não é um arquivo conhecido");

const guardianRow = (over: Record<string, unknown> = {}) => ({
  id: "g1",
  patient_id: "p1",
  full_name: "Responsável",
  phone: PHONE,
  cpf: null,
  email: null,
  ...over,
});
const patientRow = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  full_name: "João Silva",
  birth_date: "2020-05-10",
  status: "interessado",
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

function seedExistingLead(guardianOver: Record<string, unknown> = {}, patientOver: Record<string, unknown> = {}) {
  state.db.when("guardians", "select", { data: [guardianRow(guardianOver)] }, { match: (c) => c.filters.some((f) => f.method === "or") });
  state.db.when("patients", "select", { data: [patientRow(patientOver)] });
}

const payloadOf = (c: DbCall) => c.payload as Record<string, unknown>;
const hasFilter = (c: DbCall, method: string, column: string, value?: unknown) =>
  c.filters.some((f) => f.method === method && f.column === column && (value === undefined || f.value === value));

// ---------------------------------------------------------------------------
// upsertWhatsappLead
// ---------------------------------------------------------------------------
test("telefone vazio: null e nenhuma consulta", async () => {
  assert.equal(await lead.upsertWhatsappLead({ phone: "" }), null);
  assert.equal(await lead.upsertWhatsappLead({ phone: "whatsapp:" }), null);
  assert.equal(state.db.calls.length, 0);
});

test("lead já existe para o telefone e a criança: reaproveita e não cria nada", async () => {
  seedExistingLead();
  const r = await lead.upsertWhatsappLead({ phone: `whatsapp:${PHONE}`, childName: "João Silva", childBirthDate: "10/05/2020" });
  assert.deepEqual(r, { patientId: "p1", guardianId: "g1", created: false });
  assert.equal(state.db.of("patients", "insert").length, 0);
  assert.equal(state.db.of("guardians", "insert").length, 0);
  const q = state.db.of("guardians", "select")[0];
  assert.equal(q.filters.find((f) => f.method === "or")?.column, "phone.ilike.%88887777,phone.ilike.%8888-7777");
  assert.equal(state.db.filterValue(state.db.of("patients", "select")[0], "eq", "clinic_id") !== undefined, true);
});

test("responsável do lead: só completa o que está em branco (nome placeholder, cpf, email), nunca sobrescreve", async () => {
  seedExistingLead();
  await lead.upsertWhatsappLead({
    phone: PHONE,
    childName: "João Silva",
    childBirthDate: "2020-05-10",
    guardianName: "  Maria   Souza ",
    guardianCpf: "529.982.247-25",
    guardianEmail: "Maria@Exemplo.com",
  });
  const upd = state.db.of("guardians", "update");
  assert.equal(upd.length, 1);
  assert.deepEqual(upd[0].payload, { full_name: "Maria Souza", cpf: "52998224725", email: "maria@exemplo.com" });
  assert.equal(state.db.filterValue(upd[0], "eq", "id"), "g1");

  state.db = createFakeDb();
  seedExistingLead({ full_name: "Ana Real", cpf: "11144477735", email: "a@b.com" });
  await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10", guardianName: "Maria Souza", guardianCpf: "52998224725", guardianEmail: "m@e.com" });
  assert.equal(state.db.of("guardians", "update").length, 0);
});

test("nome antigo 'Responsável (contato WhatsApp)' também é tratado como placeholder", async () => {
  seedExistingLead({ full_name: "Responsável (contato WhatsApp)" });
  await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10", guardianName: "Maria Souza" });
  assert.deepEqual(state.db.of("guardians", "update")[0].payload, { full_name: "Maria Souza" });
});

test("erro ao completar o responsável é só logado e o lead ainda é devolvido", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedExistingLead();
    state.db.when("guardians", "update", { error: { message: "rls" } });
    const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10", guardianName: "Maria Souza" });
    assert.equal(r?.created, false);
    assert.equal(errors.length, 1);
  });
});

test("telefone ligado a responsável com outro número (ilike trouxe, normalização não bate): ignorado", async () => {
  seedExistingLead({ phone: "(91) 3333-7777" });
  state.db.when("patients", "insert", { data: { id: "p2" } });
  state.db.when("guardians", "insert", { data: { id: "g2" } });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10" });
  assert.deepEqual(r, { patientId: "p2", guardianId: "g2", created: true });
  assert.equal(state.db.of("patients", "select").length, 0);
});

test("celular com e sem o nono dígito, e com formato BR cru, é o mesmo responsável", async () => {
  seedExistingLead({ phone: "91 8888-7777" });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10" });
  assert.deepEqual(r, { patientId: "p1", guardianId: "g1", created: false });
});

test("criança diferente no mesmo telefone (irmão): cria outro lead em vez de misturar", async () => {
  let reads = 0;
  state.db.when("guardians", "select", () => ({ data: [guardianRow()] }), { match: (c) => c.filters.some((f) => f.method === "or") });
  state.db.when("patients", "select", () => {
    reads++;
    return { data: [patientRow()] };
  });
  state.db.when("patients", "insert", { data: { id: "p2" } });
  state.db.when("guardians", "insert", { data: { id: "g2" } });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "Pedro Silva", childBirthDate: "2021-01-02" });
  assert.deepEqual(r, { patientId: "p2", guardianId: "g2", created: true });
  assert.equal(reads, 2);
});

test("sem lead e identidade incompleta (sem nascimento, nome de uma palavra, data futura): null e nada gravado", async () => {
  for (const identity of [
    { childName: "João Silva" },
    { childBirthDate: "2020-05-10" },
    { childName: "João", childBirthDate: "2020-05-10" },
    { childName: "João Silva", childBirthDate: "2999-01-01" },
    {},
  ]) {
    state.db = createFakeDb();
    assert.equal(await lead.upsertWhatsappLead({ phone: PHONE, ...identity }), null, JSON.stringify(identity));
    assert.equal(state.db.of("patients", "insert").length, 0);
  }
});

test("cria paciente 'interessado' via chatbot e responsável financeiro/emergência; CPF vai para o responsável, nunca para o paciente", async () => {
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  const r = await lead.upsertWhatsappLead({
    phone: `whatsapp:${PHONE}`,
    childName: "  Maria   Clara Souza ",
    childBirthDate: "03/04/2019",
    guardianName: "Ana Souza",
    guardianCpf: "529.982.247-25",
    guardianEmail: "ANA@x.com",
  });
  assert.deepEqual(r, { patientId: "p9", guardianId: "g9", created: true });
  const patient = payloadOf(state.db.of("patients", "insert")[0]);
  assert.equal(patient.full_name, "Maria Clara Souza");
  assert.equal(patient.birth_date, "2019-04-03");
  assert.equal(patient.status, "interessado");
  assert.equal(patient.entry_source, "chatbot_whatsapp");
  assert.ok(patient.first_contact_at);
  assert.equal("cpf" in patient, false);
  const guardian = payloadOf(state.db.of("guardians", "insert")[0]);
  assert.deepEqual(guardian, {
    patient_id: "p9",
    full_name: "Ana Souza",
    phone: PHONE,
    cpf: "52998224725",
    email: "ana@x.com",
    is_financial: true,
    is_emergency_contact: true,
  });
  assert.deepEqual(state.merged, ["p9"]);
  assert.equal(state.db.of("audit_log").length, 0);
});

test("responsável sem nome ainda: grava o rótulo neutro 'Responsável'; CPF/e-mail inválidos viram null", async () => {
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03", guardianCpf: "111.111.111-11", guardianEmail: "nao-e-email" });
  const g = payloadOf(state.db.of("guardians", "insert")[0]);
  assert.equal(g.full_name, "Responsável");
  assert.equal(g.cpf, null);
  assert.equal(g.email, null);
});

test("erro ao criar o paciente: null, loga, não cria responsável", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.db.when("patients", "insert", { data: null, error: { message: "unique" } });
    const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03" });
    assert.equal(r, null);
    assert.equal(errors.length, 1);
    assert.equal(state.db.of("guardians", "insert").length, 0);
  });
});

test("erro ao criar o responsável: descarta só o paciente recém-criado (intake_steps antes) e devolve null", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.db.when("patients", "insert", { data: { id: "p9" } });
    state.db.when("guardians", "insert", { data: null, error: { message: "fk" } });
    const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03" });
    assert.equal(r, null);
    assert.equal(errors.length, 1);
    const order = state.db.calls.filter((c) => c.op === "delete").map((c) => c.table);
    assert.deepEqual(order, ["intake_steps", "patients"]);
    assert.equal(state.db.filterValue(state.db.of("patients", "delete")[0], "eq", "id"), "p9");
    assert.equal(state.db.filterValue(state.db.of("intake_steps", "delete")[0], "eq", "patient_id"), "p9");
  });
});

test("corrida entre webhooks: se outro lead da mesma criança já existe, descarta o nosso e usa o dele", async () => {
  let guardianReads = 0;
  state.db.when(
    "guardians",
    "select",
    () => {
      guardianReads++;
      return { data: guardianReads === 1 ? [] : [guardianRow({ id: "gw", patient_id: "pw" }), guardianRow({ id: "g9", patient_id: "p9" })] };
    },
    { match: (c) => c.filters.some((f) => f.method === "or") },
  );
  state.db.when("patients", "select", {
    data: [patientRow({ id: "pw", created_at: "2026-01-01T00:00:00Z" }), patientRow({ id: "p9", created_at: "2026-01-01T00:00:05Z" })],
  });
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10", guardianName: "Maria Souza" });
  assert.deepEqual(r, { patientId: "pw", guardianId: "gw", created: false });
  const deletes = state.db.calls.filter((c) => c.op === "delete").map((c) => c.table);
  assert.deepEqual(deletes, ["guardians", "intake_steps", "patients"]);
  assert.equal(state.db.filterValue(state.db.of("guardians", "delete")[0], "eq", "id"), "g9");
  assert.equal(state.merged.length, 0);
  assert.deepEqual(state.db.of("guardians", "update")[0].payload, { full_name: "Maria Souza" });
});

test("mesma criança já cadastrada por outro caminho: funde e devolve o sobrevivente com o responsável financeiro", async () => {
  state.survivor = "pOld";
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  state.db.when("guardians", "select", { data: { id: "gOld" } }, { match: (c) => !c.filters.some((f) => f.method === "or") });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03" });
  assert.deepEqual(r, { patientId: "pOld", guardianId: "gOld", created: false });
  const q = state.db.of("guardians", "select").find((c) => hasFilter(c, "eq", "patient_id", "pOld"))!;
  assert.deepEqual(state.db.filterValue(q, "order", "is_financial"), { ascending: false });
});

test("sobrevivente da fusão sem responsável: PINADO devolve o paciente novo (p9) como criado, mesmo já fundido", async () => {
  state.survivor = "pOld";
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  const r = await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03" });
  // PINADO: se o paciente sobrevivente não tem responsável, devolve o id do paciente que acabou de ser criado.
  assert.deepEqual(r, { patientId: "p9", guardianId: "g9", created: true });
});

test("exceção inesperada: null, nunca lança para o webhook", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.throwOnAdmin = true;
    assert.equal(await lead.upsertWhatsappLead({ phone: PHONE, childName: "Maria Clara", childBirthDate: "2019-04-03" }), null);
    assert.equal(errors.length, 1);
  });
});

test("telefone com menos de 8 dígitos: nem procura candidatos, mas ainda cria o lead se a identidade estiver completa", async () => {
  state.db.when("patients", "insert", { data: { id: "p9" } });
  state.db.when("guardians", "insert", { data: { id: "g9" } });
  const r = await lead.upsertWhatsappLead({ phone: "1234", childName: "Maria Clara", childBirthDate: "2019-04-03" });
  // PINADO: telefone curtíssimo vira "+551234" e gera lead assim mesmo.
  assert.equal(r?.created, true);
  assert.equal(payloadOf(state.db.of("guardians", "insert")[0]).phone, "+551234");
  assert.equal(state.db.of("guardians", "select").length, 0);
});

// ---------------------------------------------------------------------------
// attachLeadDocument
// ---------------------------------------------------------------------------
const attach = (over: Partial<Parameters<typeof lead.attachLeadDocument>[0]> = {}) =>
  lead.attachLeadDocument({ patientId: "p1", phone: PHONE, buffer: PDF, kind: "laudo", sourceKey: "https://m/1", ...over });

test("arquivo vazio, grande demais ou de formato desconhecido são recusados sem tocar no banco", async () => {
  assert.deepEqual(await attach({ buffer: Buffer.alloc(0) }), { ok: false, error: "Arquivo vazio.", code: "failed" });
  const big = await attach({ buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });
  assert.deepEqual(big, { ok: false, error: "Arquivo acima do limite de 25MB.", code: "too_large" });
  const bad = await attach({ buffer: GARBAGE });
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.code, "unsupported");
  // GIF é reconhecido pelo conteúdo mas não está na lista aceita
  const gif = await attach({ buffer: Buffer.from("GIF89a....") });
  assert.equal(!gif.ok && gif.code, "unsupported");
  assert.equal(state.db.calls.length, 0);
  assert.equal(state.db.storageCalls.length, 0);
});

test("sobe para o bucket privado e registra o documento com o tipo REAL do conteúdo", async () => {
  state.db.when("documents", "insert", { data: { id: "d1" } });
  const r = await attach({ buffer: JPEG, kind: "guia", contentTypeHint: "application/pdf; charset=x", originalName: "minha guia.PDF", contentSha256: "abc" });
  assert.equal(r.ok, true);
  assert.ok(r.ok && r.documentId === "d1" && r.duplicate === false && r.mime === "image/jpeg");
  assert.ok(r.ok && /^leads\/5591988887777\/\d+-guia-[a-z0-9]{6}\.jpg$/.test(r.storagePath));
  const up = state.db.storageCalls[0];
  assert.equal(up.bucket, "clinic-documents");
  assert.equal(up.method, "upload");
  assert.deepEqual(up.args[2], { contentType: "image/jpeg", upsert: false });
  const row = payloadOf(state.db.of("documents", "insert")[0]);
  assert.deepEqual(row, {
    patient_id: "p1",
    category: "autorizacao",
    storage_path: r.ok ? r.storagePath : "",
    uploaded_by: null,
    shared_with_family: false,
    note: "Enviado por WhatsApp",
    source: "whatsapp",
    source_key: "https://m/1",
    original_name: "minha_guia.jpg",
    mime_type: "image/jpeg",
    content_sha256: "abc",
  });
});

test("Content-Type informado diferente do real gera aviso; sem nome usa o tipo do documento; sem hash grava null", async () => {
  await withConsoleCapture(async ({ warns }) => {
    state.db.when("documents", "insert", { data: { id: "d1" } });
    await attach({ buffer: PNG, kind: "carteirinha", contentTypeHint: "application/pdf" });
    assert.equal(warns.length, 1);
    const row = payloadOf(state.db.of("documents", "insert")[0]);
    assert.equal(row.original_name, "carteirinha.png");
    assert.equal(row.category, "carteirinha");
    assert.equal(row.content_sha256, null);
  });
});

test("reentrega do mesmo arquivo (mesmo sourceKey): devolve o documento existente, sem upload nem insert", async () => {
  state.db.when("documents", "select", { data: { id: "dOld", storage_path: "leads/x/old.pdf", mime_type: null } });
  const r = await attach();
  assert.deepEqual(r, { ok: true, documentId: "dOld", storagePath: "leads/x/old.pdf", mime: "application/pdf", duplicate: true });
  assert.equal(state.db.storageCalls.length, 0);
  assert.equal(state.db.of("documents", "insert").length, 0);
  const q = state.db.of("documents", "select")[0];
  assert.equal(state.db.filterValue(q, "eq", "patient_id"), "p1");
  assert.equal(state.db.filterValue(q, "eq", "source_key"), "https://m/1");
});

test("falha no upload: erro para o usuário, nenhuma linha em documents", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.db.whenStorage("upload", { error: { message: "cheio" } });
    const r = await attach();
    assert.deepEqual(r, { ok: false, error: "Falha ao salvar o arquivo.", code: "failed" });
    assert.equal(state.db.of("documents", "insert").length, 0);
    assert.equal(errors.length, 1);
  });
});

test("falha ao registrar: remove o objeto recém-subido (sem órfão) e devolve erro", async () => {
  await withConsoleCapture(async () => {
    state.db.when("documents", "insert", { data: null, error: { message: "check" } });
    const r = await attach();
    assert.deepEqual(r, { ok: false, error: "Falha ao registrar o documento.", code: "failed" });
    const rm = state.db.storageCalls.find((c) => c.method === "remove")!;
    assert.deepEqual(rm.args[0], [state.db.storageCalls[0].args[0]]);
  });
});

test("corrida (23505): remove o objeto e devolve a linha vencedora como duplicado; sem vencedora vira falha", async () => {
  state.db.when("documents", "insert", { data: null, error: { message: "dup", code: "23505" } });
  state.db.when("documents", "select", { data: null }, { once: true });
  state.db.when("documents", "select", { data: { id: "dWin", storage_path: "leads/x/win.pdf", mime_type: "application/pdf" } });
  const r = await attach();
  assert.deepEqual(r, { ok: true, documentId: "dWin", storagePath: "leads/x/win.pdf", mime: "application/pdf", duplicate: true });
  assert.ok(state.db.storageCalls.some((c) => c.method === "remove"));

  await withConsoleCapture(async () => {
    state.db = createFakeDb();
    state.db.when("documents", "insert", { data: null, error: { message: "dup", code: "23505" } });
    const lost = await attach();
    assert.equal(lost.ok, false);
  });
});

test("exceção inesperada vira falha genérica", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.throwOnAdmin = true;
    const r = await attach();
    assert.deepEqual(r, { ok: false, error: "Falha inesperada ao salvar o documento.", code: "failed" });
    assert.equal(errors.length, 1);
  });
});

// ---------------------------------------------------------------------------
// registerLeadMedia
// ---------------------------------------------------------------------------
const media = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://m/${i + 1}`, contentType: "image/jpeg" }));
const dl = (url: string, buffer: Buffer, sha = `sha-${url}`) => state.downloads.set(url, { buffer, mime: "image/jpeg", sha256: sha });
const register = (over: Partial<Parameters<typeof lead.registerLeadMedia>[0]> = {}) =>
  lead.registerLeadMedia({ identity: { phone: PHONE, childName: "João Silva", childBirthDate: "2020-05-10" }, media: media(1), kind: "laudo", ...over });

const emptyResult = { saved: 0, duplicates: 0, contentDuplicates: 0, unsupported: 0, failed: 0, patientId: null, documentIds: [], storagePaths: [], adopted: 0 };

test("telefone inválido: todas as mídias contam como falha e nada é consultado", async () => {
  const r = await register({ identity: { phone: "" }, media: media(3) });
  assert.deepEqual(r, { ...emptyResult, failed: 3 });
  assert.equal(state.db.calls.length, 0);
});

test("com lead: baixa, confere duplicidade, anexa e devolve ponteiros", async () => {
  seedExistingLead();
  dl("https://m/1", JPEG);
  state.db.when("documents", "insert", { data: { id: "d1" } });
  const r = await register();
  assert.equal(r.patientId, "p1");
  assert.equal(r.saved, 1);
  assert.equal(r.duplicates, 0);
  assert.deepEqual(r.documentIds, ["d1"]);
  assert.equal(r.storagePaths.length, 1);
  const row = payloadOf(state.db.of("documents", "insert")[0]);
  assert.equal(row.source_key, "https://m/1");
  assert.equal(row.content_sha256, "sha-https://m/1");
  assert.equal(row.category, "laudo");
});

test("mídia já registrada pela URL: conta como duplicada, devolve o ponteiro e nem baixa de novo", async () => {
  seedExistingLead();
  state.db.when("documents", "select", { data: { id: "dOld", storage_path: "leads/old.jpg", mime_type: "image/jpeg" } });
  dl("https://m/1", JPEG);
  const r = await register();
  assert.equal(r.duplicates, 1);
  assert.equal(r.saved, 0);
  assert.deepEqual(r.documentIds, ["dOld"]);
  assert.deepEqual(r.storagePaths, ["leads/old.jpg"]);
  assert.equal(state.db.storageCalls.filter((c) => c.method === "upload").length, 0);
});

test("mesmo conteúdo reenviado com URL nova: ignorado, não grava nem devolve ponteiro", async () => {
  seedExistingLead();
  dl("https://m/1", JPEG, "mesmo-hash");
  state.db.when("documents", "select", { data: [{ content_sha256: "mesmo-hash" }] }, { match: (c) => hasFilter(c, "eq", "content_sha256") });
  const r = await register();
  assert.equal(r.contentDuplicates, 1);
  assert.equal(r.saved, 0);
  assert.deepEqual(r.documentIds, []);
  assert.equal(state.db.of("documents", "insert").length, 0);
});

test("download falho conta como falha; formato não suportado e falha técnica ao anexar são contados à parte", async () => {
  seedExistingLead();
  dl("https://m/2", GARBAGE);
  dl("https://m/3", JPEG);
  state.db.when("documents", "insert", { data: null, error: { message: "x" } });
  await withConsoleCapture(async () => {
    const r = await register({ media: media(3) });
    assert.equal(r.failed, 2); // m/1 sem download + m/3 falha ao registrar
    assert.equal(r.unsupported, 1);
    assert.equal(r.saved, 0);
  });
});

test("reentrega do documento na corrida (anexo devolve duplicate): conta como duplicada", async () => {
  seedExistingLead();
  dl("https://m/1", JPEG);
  state.db.when("documents", "select", { data: { id: "dW", storage_path: "leads/w.jpg", mime_type: "image/jpeg" } }, { match: (c) => hasFilter(c, "eq", "source_key"), once: false });
  // a 1ª leitura por source_key (antes do download) já acha o documento
  const r = await register();
  assert.equal(r.duplicates, 1);
});

test("sem lead (identidade incompleta): salva o arquivo em leads/pending/<telefone>/ com chave estável da URL, patientId nulo", async () => {
  dl("https://m/1", JPEG);
  const r = await register({ identity: { phone: PHONE } });
  assert.equal(r.patientId, null);
  assert.equal(r.saved, 1);
  assert.equal(r.storagePaths.length, 1);
  assert.deepEqual(r.documentIds, []);
  const { createHash } = await import("node:crypto");
  const key = createHash("sha1").update("https://m/1").digest("hex").slice(0, 16);
  assert.equal(r.storagePaths[0], `leads/pending/5591988887777/${key}-laudo.jpg`);
  assert.equal(state.db.of("documents").length, 0);
});

test("sem lead: arquivo já existente no storage (409) é duplicado; formato ruim e erro técnico são contados", async () => {
  dl("https://m/1", JPEG);
  dl("https://m/2", GARBAGE);
  dl("https://m/3", PNG);
  state.db.whenStorageSeq("upload", [{ error: { message: "The resource already exists", statusCode: "409" } }, { error: { message: "disco" } }]);
  await withConsoleCapture(async () => {
    const r = await register({ identity: { phone: PHONE }, media: media(3) });
    assert.equal(r.duplicates, 1);
    assert.equal(r.unsupported, 1);
    assert.equal(r.failed, 1);
    assert.equal(r.saved, 0);
  });
  // o formato ruim nem chega a subir
  assert.equal(state.db.storageCalls.filter((c) => c.method === "upload").length, 2);
});

test("sem lead: arquivo grande demais nunca chega a subir (download recusa); pendente > 25MB conta como falha", async () => {
  state.downloads.set("https://m/1", { buffer: Buffer.concat([JPEG, Buffer.alloc(25 * 1024 * 1024)]), mime: "image/jpeg", sha256: "h" });
  const r = await register({ identity: { phone: PHONE } });
  assert.equal(r.failed, 1);
  assert.equal(state.db.storageCalls.filter((c) => c.method === "upload").length, 0);
});

test("exceção no meio: o que não foi contado vira falha e nada é relançado", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.throwOnAdmin = true;
    const r = await register({ media: media(2) });
    assert.equal(r.failed, 2);
    assert.equal(errors.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Arquivos pendentes adotados quando o lead passa a existir
// ---------------------------------------------------------------------------
test("adota arquivos pendentes: move para o caminho definitivo e cria o documento com source_key pending:<chave>", async () => {
  seedExistingLead();
  state.db.whenStorage("list", { data: [{ name: "abc123-laudo.pdf" }, { name: "xyz-pedido_medico.jpg" }, { name: "lixo.txt" }, { name: "semkind.pdf" }] });
  let n = 0;
  state.db.when("documents", "insert", () => ({ data: { id: `dAd${++n}` } }));
  const r = await register({ media: [] });
  assert.equal(r.adopted, 2);
  assert.deepEqual(r.documentIds, ["dAd1", "dAd2"]);
  assert.equal(r.storagePaths.length, 2);
  const list = state.db.storageCalls.find((c) => c.method === "list")!;
  assert.equal(list.args[0], "leads/pending/5591988887777");
  const moves = state.db.storageCalls.filter((c) => c.method === "move");
  assert.equal(moves[0].args[0], "leads/pending/5591988887777/abc123-laudo.pdf");
  assert.match(String(moves[0].args[1]), /^leads\/5591988887777\/\d+-laudo-[a-z0-9]{6}\.pdf$/);
  const rows = state.db.of("documents", "insert").map(payloadOf);
  assert.equal(rows[0].source_key, "pending:abc123");
  assert.equal(rows[0].original_name, "laudo.pdf");
  assert.equal(rows[0].mime_type, "application/pdf");
  assert.equal(rows[1].category, "pedido_medico");
  assert.equal(rows[1].source_key, "pending:xyz");
  assert.equal(rows[0].uploaded_by, null);
});

test("pendente cujo documento já existe: apaga o pendente em vez de mover", async () => {
  seedExistingLead();
  state.db.whenStorage("list", { data: [{ name: "abc123-laudo.pdf" }] });
  state.db.when("documents", "select", { data: { id: "dOld", storage_path: "x", mime_type: null } });
  const r = await register({ media: [] });
  assert.equal(r.adopted, 0);
  assert.equal(state.db.storageCalls.filter((c) => c.method === "move").length, 0);
  const rm = state.db.storageCalls.find((c) => c.method === "remove")!;
  assert.deepEqual(rm.args[0], ["leads/pending/5591988887777/abc123-laudo.pdf"]);
});

test("pendente: erro ao mover é pulado; erro ao registrar devolve o arquivo ao lugar de origem", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedExistingLead();
    state.db.whenStorage("list", { data: [{ name: "a1-laudo.pdf" }] });
    state.db.whenStorage("move", { error: { message: "sem permissão" } });
    const r = await register({ media: [] });
    assert.equal(r.adopted, 0);
    assert.equal(state.db.of("documents", "insert").length, 0);
    assert.equal(errors.length, 1);

    state.db = createFakeDb();
    seedExistingLead();
    state.db.whenStorage("list", { data: [{ name: "a1-laudo.pdf" }] });
    state.db.when("documents", "insert", { data: null, error: { message: "check" } });
    const r2 = await register({ media: [] });
    assert.equal(r2.adopted, 0);
    const moves = state.db.storageCalls.filter((c) => c.method === "move");
    assert.equal(moves.length, 2);
    assert.equal(moves[1].args[0], moves[0].args[1]);
    assert.equal(moves[1].args[1], moves[0].args[0]);
  });
});

// ---------------------------------------------------------------------------
// enrichLeadFromDocuments
// ---------------------------------------------------------------------------
const doc = (id: string, category: string, mime: string | null = "application/pdf") => ({ id, storage_path: `leads/${id}.pdf`, category, mime_type: mime, uploaded_at: "2026-01-01" });
const blob = (bytes = 10) => ({ data: { arrayBuffer: async () => new Uint8Array(bytes).buffer }, error: null });

const extractionOf = (over: Record<string, unknown> = {}) => ({
  patient: { full_name: "João Silva", birth_date: "10/05/2020", cpf: "529.982.247-25", sexo: "M", naturalidade: "Belém", cid: "F84.0", complaint_hint: "atraso de fala" },
  guardian: { full_name: "Maria Souza", cpf: "111.444.777-35", rg: "1234567", phone: null, email: "Maria@x.com", relationship: "mae" },
  address: { cep: "66000-000", logradouro: "Rua A", numero: "10", complemento: null, bairro: "Centro", cidade: "Belém", uf: "pa" },
  insurance: { insurer_name: "Unimed", insurer_id: null, insurer_match_score: null, card_number: "999", plan_name: "Basic", card_valid_until: "31/12/2027" },
  authorization: { guide_number: null, procedure_code: null, sessions_authorized: null, valid_from: null, valid_to: null, authorization_password: null, password_valid_until: null },
  additional_children: [],
  documents: [{ index: 0, kind: "laudo", summary: "" }],
  confidence: {},
  warnings: [],
  ...over,
});

function seedEnrich(docs = [doc("d1", "outro")], opts: { download?: unknown; patient?: unknown } = {}) {
  process.env.GEMINI_API_KEY = "k";
  state.db.when("documents", "select", { data: docs });
  state.db.whenStorage("download", opts.download ?? blob());
  state.db.when("patients", "select", { data: { clinic_id: "c1" } }, { match: (c) => c.columns === "clinic_id" });
  state.db.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }] });
  state.db.when(
    "patients",
    "select",
    {
      data:
        opts.patient !== undefined
          ? opts.patient
          : { id: "p1", clinic_id: "c1", cid: null, complaint: "", sexo: null, naturalidade: "Ananindeua", cpf: null, address_cep: null, address_logradouro: null, address_numero: null, address_complemento: null, address_bairro: null, address_cidade: null, address_uf: null },
    },
    { match: (c) => (c.columns ?? "").includes("address_cep") },
  );
  state.db.when("guardians", "select", { data: { id: "g1", full_name: "Responsável", cpf: null, email: null, rg: null, relationship: null } });
  state.extraction = () => ({ success: true, result: extractionOf(), model: "m" });
}

test("sem GEMINI_API_KEY: não faz nada", async () => {
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.calls.length, 0);
});

test("sem documentos do WhatsApp aceitos: não chama a IA", async () => {
  seedEnrich([doc("d1", "outro", "text/plain"), doc("d2", "outro", null)]);
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.extractCalls.length, 0);
  const q = state.db.of("documents", "select")[0];
  assert.equal(state.db.filterValue(q, "eq", "source"), "whatsapp");
  assert.equal(state.db.filterValue(q, "eq", "patient_id"), "p1");
});

test("mesmo conjunto de documentos da última execução (audit lead_enriched): não repete a chamada paga", async () => {
  seedEnrich([doc("d1", "outro"), doc("d2", "laudo")]);
  state.db.when("audit_log", "select", { data: { after: { document_ids: ["d2", "d1"] } } });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.extractCalls.length, 0);
  const q = state.db.of("audit_log", "select")[0];
  assert.equal(state.db.filterValue(q, "eq", "action"), "lead_enriched");
  assert.equal(state.db.filterValue(q, "eq", "row_id"), "p1");
});

test("conjunto diferente da última execução: executa", async () => {
  seedEnrich([doc("d1", "outro"), doc("d3", "laudo")]);
  state.db.when("audit_log", "select", { data: { after: { document_ids: ["d1", "d2"] } } });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.extractCalls.length, 1);
});

test("envia até 6 documentos, na prioridade carteirinha > laudo > guia > pedido > certidão > identidade > comprovante > outros", async () => {
  const cats = ["outro", "comprovante_residencia", "documento_identidade", "certidao_nascimento", "pedido_medico", "autorizacao", "laudo", "carteirinha"];
  seedEnrich(cats.map((c, i) => doc(`d${i}`, c)));
  state.extraction = () => ({ success: false, error: "x" });
  await withConsoleCapture(async () => {
    await lead.enrichLeadFromDocuments("p1");
  });
  const downloaded = state.db.storageCalls.filter((c) => c.method === "download").map((c) => c.args[0]);
  assert.deepEqual(downloaded, ["leads/d7.pdf", "leads/d6.pdf", "leads/d5.pdf", "leads/d4.pdf", "leads/d3.pdf", "leads/d2.pdf"]);
  assert.equal(state.extractCalls[0].files.length, 6);
});

test("download que falha é pulado; sem nenhum arquivo baixado não chama a IA", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedEnrich([doc("d1", "outro")], { download: { data: null, error: { message: "sumiu" } } });
    await lead.enrichLeadFromDocuments("p1");
    assert.equal(state.extractCalls.length, 0);
    assert.equal(errors.length, 1);
  });
});

test("teto total de 18MB: o documento que estoura é pulado, mas o primeiro sempre entra", async () => {
  seedEnrich([doc("d1", "carteirinha"), doc("d2", "laudo"), doc("d3", "autorizacao")]);
  const sizes = [10 * 1024 * 1024, 10 * 1024 * 1024, 4 * 1024 * 1024];
  let i = 0;
  const orig = state.db.client.storage.from;
  state.db.client.storage.from = (bucket: string) => ({ ...orig(bucket), download: async () => blob(sizes[i++]) });
  state.extraction = () => ({ success: false, error: "x" });
  await withConsoleCapture(async () => {
    await lead.enrichLeadFromDocuments("p1");
  });
  assert.deepEqual(state.extractCalls[0].files.map((f) => f.index), [0, 1]);
});

test("extração falha: loga e não grava nada nem registra auditoria", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedEnrich();
    state.extraction = () => ({ success: false, error: "sem IA" });
    await lead.enrichLeadFromDocuments("p1");
    assert.equal(state.db.of("patients", "update").length, 0);
    assert.equal(state.db.of("audit_log", "insert").length, 0);
    assert.equal(errors.length, 1);
  });
});

test("extração ok: preenche SÓ campos em branco do paciente e do responsável, cria convênio, reclassifica 'outro' e audita", async () => {
  seedEnrich();
  state.db.when("documents", "update", { data: [{ id: "d1" }] });
  await lead.enrichLeadFromDocuments("p1");
  assert.deepEqual(state.extractCalls[0].insurerNames, ["Unimed"]);

  const patientPatch = payloadOf(state.db.of("patients", "update")[0]);
  // naturalidade já tinha "Ananindeua": não é sobrescrita; complaint "" conta como em branco
  assert.deepEqual(patientPatch, {
    cid: "F84.0",
    complaint: "atraso de fala",
    sexo: "M",
    address_cep: "66000000",
    address_logradouro: "Rua A",
    address_numero: "10",
    address_bairro: "Centro",
    address_cidade: "Belém",
    address_uf: "PA",
    cpf: "52998224725",
  });

  const guardianPatch = payloadOf(state.db.of("guardians", "update")[0]);
  assert.deepEqual(guardianPatch, { email: "maria@x.com", cpf: "11144477735", rg: "1234567", relationship: "mae", full_name: "Maria Souza" });

  const ins = payloadOf(state.db.of("patient_insurance", "insert")[0]);
  assert.deepEqual(ins, { patient_id: "p1", insurer_id: "i1", card_number: "999", plan_name: "Basic", card_valid_until: "2027-12-31", is_private: false });

  const reclass = state.db.of("documents", "update")[0];
  assert.deepEqual(reclass.payload, { category: "laudo" });
  assert.equal(state.db.filterValue(reclass, "eq", "id"), "d1");
  assert.equal(state.db.filterValue(reclass, "eq", "category"), "outro");

  const audit = payloadOf(state.db.of("audit_log", "insert")[0]);
  assert.equal(audit.table_name, "patients");
  assert.equal(audit.row_id, "p1");
  assert.equal(audit.action, "lead_enriched");
  const after = audit.after as { fields: string[]; insurance_created: boolean; reclassified: number; document_ids: string[] };
  assert.equal(after.insurance_created, true);
  assert.equal(after.reclassified, 1);
  assert.deepEqual(after.document_ids, ["d1"]);
  assert.ok(after.fields.includes("patients.cid"));
  assert.ok(after.fields.includes("guardians.rg"));
  assert.ok(after.fields.includes("patient_insurance"));
});

test("CPF da criança já usado por outro paciente: não grava o CPF; CPF do responsável igual ao da criança é descartado", async () => {
  seedEnrich();
  state.db.when("patients", "select", { data: { id: "outro" } }, { match: (c) => hasFilter(c, "eq", "cpf") });
  state.extraction = () => ({ success: true, result: extractionOf({ guardian: { ...extractionOf().guardian, cpf: "529.982.247-25" } }), model: "m" });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal("cpf" in payloadOf(state.db.of("patients", "update")[0]), false);
  // sem o CPF no paciente, o do responsável (igual ao da criança extraída) passa: patch do paciente não tem cpf
  assert.equal(payloadOf(state.db.of("guardians", "update")[0]).cpf, "52998224725");
});

test("CPF do responsável igual ao CPF que a criança acabou de receber não é gravado no responsável", async () => {
  seedEnrich();
  state.extraction = () => ({ success: true, result: extractionOf({ guardian: { ...extractionOf().guardian, cpf: "529.982.247-25" } }), model: "m" });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal("cpf" in payloadOf(state.db.of("guardians", "update")[0]), false);
});

test("convênio já vinculado ao paciente não é duplicado; sem número do cartão também não cria", async () => {
  seedEnrich();
  state.db.when("patient_insurance", "select", { data: [{ id: "pi1" }] });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.of("patient_insurance", "insert").length, 0);

  state.db = createFakeDb();
  seedEnrich();
  state.extraction = () => ({ success: true, result: extractionOf({ insurance: { ...extractionOf().insurance, card_number: null } }), model: "m" });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.of("patient_insurance").length, 0);
});

test("plano que não casa com nenhum convênio cadastrado não cria vínculo", async () => {
  seedEnrich();
  state.extraction = () => ({ success: true, result: extractionOf({ insurance: { ...extractionOf().insurance, insurer_name: "Plano Desconhecido XYZ" } }), model: "m" });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.of("patient_insurance", "insert").length, 0);
});

test("categoria 'outro' devolvida pela IA nunca reclassifica; documento que já tinha categoria específica não muda", async () => {
  seedEnrich();
  state.extraction = () => ({ success: true, result: extractionOf({ documents: [{ index: 0, kind: "desconhecido", summary: "" }] }), model: "m" });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.of("documents", "update").length, 0);
  const audit = (payloadOf(state.db.of("audit_log", "insert")[0]).after as { reclassified: number });
  assert.equal(audit.reclassified, 0);
});

test("paciente que não existe mais: não aplica nada, mas a auditoria é gravada com campos vazios", async () => {
  seedEnrich([doc("d1", "outro")], { patient: null });
  await lead.enrichLeadFromDocuments("p1");
  assert.equal(state.db.of("patients", "update").length, 0);
  const after = payloadOf(state.db.of("audit_log", "insert")[0]).after as { fields: string[] };
  assert.deepEqual(after.fields, []);
});

test("erro do banco ao enriquecer paciente é logado e o campo não entra na lista de preenchidos", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedEnrich();
    state.db.when("patients", "update", { error: { message: "rls" } });
    await lead.enrichLeadFromDocuments("p1");
    assert.equal(errors.length, 1);
    const after = payloadOf(state.db.of("audit_log", "insert")[0]).after as { fields: string[] };
    assert.equal(after.fields.some((f) => f.startsWith("patients.")), false);
    assert.ok(after.fields.includes("guardians.rg"));
  });
});

test("falha ao gravar a auditoria é só logada; exceção geral nunca sobe", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedEnrich();
    state.db.when("audit_log", "insert", { error: { message: "rls" } });
    await lead.enrichLeadFromDocuments("p1");
    assert.equal(errors.length, 1);

    state.throwOnAdmin = true;
    process.env.GEMINI_API_KEY = "k";
    await lead.enrichLeadFromDocuments("p1");
    assert.equal(errors.length, 2);
  });
});

// ---------------------------------------------------------------------------
// promoteDraftToLead
// ---------------------------------------------------------------------------
const draft = (over: Record<string, unknown> = {}) => ({ id: "dr1", status: "extracted", source_phone: PHONE, extracted: extractionOf(), ...over });

test("rascunho inexistente, não extraído, sem telefone ou sem dados do paciente: null sem efeitos", async () => {
  assert.equal(await lead.promoteDraftToLead("dr1"), null);
  for (const over of [{ status: "pending" }, { source_phone: null }, { extracted: null }, { extracted: { guardian: {} } }]) {
    state.db = createFakeDb();
    state.db.when("registration_drafts", "select", { data: draft(over) });
    assert.equal(await lead.promoteDraftToLead("dr1"), null, JSON.stringify(over));
    assert.equal(state.db.of("registration_drafts", "update").length, 0);
  }
});

test("sem nome+nascimento extraídos e sem lead prévio: null e o rascunho continua na fila", async () => {
  state.db.when("registration_drafts", "select", { data: draft({ extracted: extractionOf({ patient: { ...extractionOf().patient, birth_date: null } }) }) });
  assert.equal(await lead.promoteDraftToLead("dr1"), null);
  assert.equal(state.db.of("registration_drafts", "update").length, 0);
});

test("promove: copia os arquivos para documents, liga arquivos e rascunho ao paciente e aplica a extração (sem mudar o status)", async () => {
  seedExistingLead();
  state.db.when("registration_drafts", "select", { data: draft() });
  state.db.when("registration_draft_files", "select", {
    data: [
      { id: "f1", storage_path: "drafts/a.pdf", mime_type: "application/pdf", original_name: "laudo.pdf", twilio_media_url: "https://m/a", detected_type: "autorizacao" },
      { id: "f2", storage_path: "drafts/b.pdf", mime_type: "application/pdf", original_name: null, twilio_media_url: null, detected_type: null },
      { id: "f3", storage_path: "drafts/c.pdf", mime_type: "application/pdf", original_name: "c.pdf", twilio_media_url: null, detected_type: "laudo" },
    ],
  });
  state.db.whenStorage("download", { data: { arrayBuffer: async () => PDF.buffer.slice(PDF.byteOffset, PDF.byteOffset + PDF.byteLength) }, error: null }, { once: false });
  let n = 0;
  state.db.when("documents", "insert", () => ({ data: { id: `dd${++n}` } }));
  // patient/guardian reads usados por applyExtractionToLead
  state.db.when("patients", "select", { data: { id: "p1", clinic_id: "c1", cid: null, complaint: null, sexo: null, naturalidade: null, cpf: null, address_cep: null, address_logradouro: null, address_numero: null, address_complemento: null, address_bairro: null, address_cidade: null, address_uf: null } }, { match: (c) => (c.columns ?? "").includes("address_cep") });

  const r = await lead.promoteDraftToLead("dr1");
  assert.deepEqual(r, { patientId: "p1" });

  const docs = state.db.of("documents", "insert").map(payloadOf);
  assert.equal(docs.length, 3);
  assert.equal(docs[0].source_key, "https://m/a");
  assert.equal(docs[0].category, "autorizacao");
  assert.equal(docs[1].source_key, "draft-file:f2");
  assert.equal(docs[1].category, "outro");
  assert.equal(docs[1].original_name, "outro.pdf");

  const fileUpdates = state.db.of("registration_draft_files", "update");
  assert.deepEqual(fileUpdates.map((u) => u.payload), [{ document_id: "dd1" }, { document_id: "dd2" }, { document_id: "dd3" }]);
  assert.deepEqual(fileUpdates.map((u) => state.db.filterValue(u, "eq", "id")), ["f1", "f2", "f3"]);

  const draftUpdates = state.db.of("registration_drafts", "update");
  assert.deepEqual(draftUpdates.map((u) => u.payload), [{ patient_id: "p1", guardian_id: "g1" }]);
  assert.equal(draftUpdates.some((u) => "status" in payloadOf(u)), false);

  const fq = state.db.of("registration_draft_files", "select")[0];
  assert.equal(state.db.filterValue(fq, "eq", "draft_id"), "dr1");
  assert.equal(fq.filters.some((f) => f.method === "is" && f.column === "document_id" && f.value === null), true);
  // extração aplicada ao paciente
  assert.ok(state.db.of("patients", "update").length >= 1);
});

test("arquivo do rascunho que não baixa ou não anexa é pulado; os demais seguem", async () => {
  await withConsoleCapture(async ({ errors }) => {
    seedExistingLead();
    state.db.when("registration_drafts", "select", { data: draft() });
    state.db.when("registration_draft_files", "select", {
      data: [
        { id: "f1", storage_path: "drafts/a.pdf", mime_type: "application/pdf", original_name: null, twilio_media_url: null, detected_type: null },
        { id: "f2", storage_path: "drafts/b.bin", mime_type: "application/pdf", original_name: null, twilio_media_url: null, detected_type: null },
      ],
    });
    let calls = 0;
    const orig = state.db.client.storage.from;
    state.db.client.storage.from = (bucket: string) => ({
      ...orig(bucket),
      download: async () => (++calls === 1 ? { data: null, error: { message: "sumiu" } } : { data: { arrayBuffer: async () => GARBAGE.buffer.slice(GARBAGE.byteOffset, GARBAGE.byteOffset + GARBAGE.byteLength) }, error: null }),
    });
    const r = await lead.promoteDraftToLead("dr1");
    assert.deepEqual(r, { patientId: "p1" });
    assert.equal(state.db.of("registration_draft_files", "update").length, 0);
    assert.equal(state.db.of("registration_drafts", "update").length, 1);
    assert.equal(errors.length >= 1, true);
  });
});

test("exceção ao promover: null e logado", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.throwOnAdmin = true;
    assert.equal(await lead.promoteDraftToLead("dr1"), null);
    assert.equal(errors.length, 1);
  });
});
