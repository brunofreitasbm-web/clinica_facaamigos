// Caracterização das actions de LEAD de app/recepcao/atendimento/actions.ts: cadastro a partir da conversa,
// transferência de mídias para o prontuário, extração por IA do chat, pendência e rascunho.
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, filterOf } from "./helpers/recepcao-actions-fake.ts";
import { am, resetAtendimentoMocks, installAtendimentoMocks } from "./helpers/recepcao-actions-atendimento-mocks.ts";

const NOW_ISO = "2026-11-28T15:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const PID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const CID = "11111111-2222-3333-4444-555555555555";
const PHONE = "+5511999990000";
const BUCKET = "clinic-documents";
let A: typeof import("@/app/recepcao/atendimento/actions");
let consoleError: ReturnType<typeof mock.method>;

before(async () => {
  installAtendimentoMocks();
  A = await import("@/app/recepcao/atendimento/actions");
});
beforeEach(() => {
  resetEnv();
  resetAtendimentoMocks();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW_ISO) });
  consoleError = mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.timers.reset();
  consoleError.mock.restore();
});
after(() => mock.reset());

const asStaff = () => env.server.on("profiles", "select", { data: { role: "recepcao", active: true } });
const pdf = { buffer: Buffer.from("x"), mime: "application/pdf" };

// ───────────────────────── registerLeadAsInteressado ─────────────────────────

const lead = (over: Record<string, unknown> = {}) => ({
  fullName: " Maria Silva ",
  birthDate: "2020-05-10",
  guardianName: " Ana ",
  guardianPhone: "11999990000",
  ...over,
});

test("registerLead: falha no cadastro devolve o erro (ou o padrão) sem vincular conversa", async () => {
  am.interessadoResult = { success: false, error: "Nome obrigatório" };
  assert.deepEqual(await A.registerLeadAsInteressado(CID, lead()), { success: false, error: "Nome obrigatório" });
  am.interessadoResult = { success: false };
  assert.deepEqual(await A.registerLeadAsInteressado(CID, lead()), { success: false, error: "Falha ao cadastrar interessado." });
  am.interessadoResult = { success: true }; // sucesso sem patientId também é falha
  assert.deepEqual(await A.registerLeadAsInteressado(CID, lead()), { success: false, error: "Falha ao cadastrar interessado." });
  assert.equal(env.server.log.length, 0);
});

test("registerLead: erro ao vincular a conversa para tudo (sem mensagens, sem mídias)", async () => {
  env.server.on("guardians", "select", { data: { id: "g1", full_name: "Ana" } });
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.deepEqual(r, { success: false, error: "Paciente cadastrado, mas a conversa não foi vinculada: rls" });
  assert.equal(env.server.calls("messages", "update").length, 0);
  assert.equal(env.admin.log.length, 0);
  assert.deepEqual(env.revalidated, []);
});

test("registerLead feliz: vincula conversa e mensagens soltas ao paciente, devolve resumo e revalida", async () => {
  am.interessadoResult = { success: true, patientId: "p1" };
  env.server.on("guardians", "select", { data: { id: "g1", full_name: "Ana Silva" } });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.deepEqual(r, {
    success: true,
    patientId: "p1",
    guardianId: "g1",
    patientName: "Maria Silva",
    guardianName: "Ana Silva",
    documentsTransferred: 0,
    warning: null,
  });
  assert.deepEqual(env.server.calls("twilio_conversations", "update")[0].payload, { patient_id: "p1", guardian_id: "g1", kind: "patient", contact_name: "Ana" });
  assert.deepEqual(filterOf(env.server.calls("twilio_conversations", "update")[0], "eq"), ["id", CID]);
  const mu = env.server.calls("messages", "update")[0];
  assert.deepEqual(mu.payload, { patient_id: "p1", guardian_id: "g1" });
  assert.deepEqual(mu.filters.map((f) => f.args), [["conversation_id", CID], ["patient_id", null]]);
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento", "/recepcao/pacientes/p1"]);
  assert.deepEqual(am.interessadoCalls, [lead()]);
});

test("registerLead: sem responsável salvo vincula guardian_id null; nome do responsável em branco vira contact_name null", async () => {
  am.interessadoResult = { success: true, patientId: "p1" };
  const r = await A.registerLeadAsInteressado(CID, lead({ guardianName: "  " }));
  assert.ok(r.success);
  assert.equal(r.guardianId, null);
  assert.equal(r.guardianName, null);
  assert.deepEqual(env.server.calls("twilio_conversations", "update")[0].payload, { patient_id: "p1", guardian_id: null, kind: "patient", contact_name: null });
});

test("registerLead: aviso do cadastro (plano/responsável) tem prioridade sobre o aviso de arquivos", async () => {
  am.interessadoResult = { success: true, patientId: "p1", error: "plano não salvo" };
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.warning, "plano não salvo");
});

// transferência de mídias (ids precisam ser UUID para passar a guarda)

function transferSetup(opts: { phone?: string } = {}) {
  asStaff();
  am.interessadoResult = { success: true, patientId: PID };
  env.admin.on("twilio_conversations", "select", { data: { phone_number: opts.phone ?? PHONE } });
}
const docInserts = () => env.admin.calls("documents", "insert");

test("transferência: ids que não são UUID ou chamador sem papel de equipe não copiam nada", async () => {
  am.interessadoResult = { success: true, patientId: "p1" };
  asStaff();
  assert.equal((await A.registerLeadAsInteressado(CID, lead())).success, true);
  assert.equal(env.admin.log.length, 0);

  resetEnv();
  am.interessadoResult = { success: true, patientId: PID };
  env.server.on("profiles", "select", { data: { role: "responsavel", active: true } });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 0);
  assert.equal(r.warning, null);
  assert.equal(env.admin.log.length, 0);
});

test("transferência: arquivos do rascunho vão para o prontuário com categoria traduzida e depois vira 'validated'", async () => {
  transferSetup();
  env.admin.on("registration_drafts", "select", { data: [{ id: "d1" }, { id: "d2" }] });
  env.admin.on("registration_draft_files", "select", {
    data: [
      { id: "f1", storage_path: "drafts/d1/guia.pdf", mime_type: "application/pdf", detected_type: "guia", document_id: null, twilio_media_url: "https://m/1" },
      { id: "f2", storage_path: "drafts/d1/rg.jpg", mime_type: "image/jpeg", detected_type: "carteirinha", document_id: null, twilio_media_url: null },
      { id: "f3", storage_path: "drafts/d1/x.jpg", mime_type: "image/jpeg", detected_type: "desconhecido", document_id: null, twilio_media_url: null },
      { id: "f4", storage_path: "drafts/d1/ja.pdf", mime_type: "application/pdf", detected_type: "laudo", document_id: "doc-existente", twilio_media_url: "https://m/4" },
    ],
  });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 3);
  assert.equal(r.warning, null);

  const q = env.admin.calls("registration_drafts", "select")[0];
  assert.deepEqual(filterOf(q, "or"), [`source_phone.ilike.%99990000%,patient_id.eq.${PID}`]);

  const docs = docInserts().map((c) => c.payload as Record<string, unknown>);
  assert.deepEqual(docs.map((d) => d.category), ["autorizacao", "carteirinha", "outro"]);
  assert.equal(docs[0].patient_id, PID);
  assert.equal(docs[0].uploaded_by, "user-1");
  assert.equal(docs[0].shared_with_family, false);
  assert.equal(docs[0].note, "Enviado no rascunho de cadastro assistido por IA");
  const copy = env.admin.storageLog.filter((s) => s.op === "copy")[0];
  assert.equal(copy.bucket, BUCKET);
  assert.equal(copy.args[0], "drafts/d1/guia.pdf");
  assert.equal(copy.args[1], `${PID}/${docs[0].id}/guia.pdf`);
  // arquivo já ligado a documento é pulado
  assert.equal(env.admin.storageLog.filter((s) => s.op === "copy").length, 3);
  // vínculo do arquivo com o documento criado
  const links = env.admin.calls("registration_draft_files", "update");
  assert.equal(links.length, 3);
  assert.deepEqual(links[0].payload, { document_id: docs[0].id });
  assert.deepEqual(filterOf(links[0], "eq"), ["id", "f1"]);
  // todos os rascunhos do telefone/paciente viram validados e ligados ao paciente
  const du = env.admin.calls("registration_drafts", "update")[0];
  assert.deepEqual(du.payload, { status: "validated", patient_id: PID });
  assert.deepEqual(filterOf(du, "in"), ["id", ["d1", "d2"]]);
});

test("transferência: falha ao copiar conta como falha; falha ao registrar remove o arquivo copiado; aviso final cita a contagem", async () => {
  transferSetup();
  env.admin.on("registration_drafts", "select", { data: [{ id: "d1" }] });
  env.admin.on("registration_draft_files", "select", {
    data: [
      { id: "f1", storage_path: "a/1.pdf", mime_type: "application/pdf", detected_type: "laudo", document_id: null, twilio_media_url: null },
      { id: "f2", storage_path: "a/2.pdf", mime_type: "application/pdf", detected_type: "laudo", document_id: null, twilio_media_url: null },
    ],
  });
  env.admin.queue("documents", "insert", { error: { message: "check" } });
  env.admin.storageErrors.set("copy", null);
  const failFirstCopy = env.admin.storage.from;
  let n = 0;
  env.admin.storage.from = (bucket: string) => {
    const base = failFirstCopy(bucket);
    return { ...base, copy: async (...args: unknown[]) => (n++ === 0 ? (env.admin.storageLog.push({ bucket, op: "copy", args }), { error: { message: "sem espaço" } }) : base.copy(...args)) };
  };
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 0);
  assert.equal(r.warning, "2 arquivo(s) da conversa não foram anexados ao prontuário — envie-os pela ficha do paciente.");
  assert.equal(docInserts().length, 1); // o 1º nem chegou ao insert
  assert.equal(env.admin.storageLog.filter((s) => s.op === "remove").length, 1); // o 2º foi removido do Storage
  assert.equal(env.admin.calls("registration_draft_files", "update").length, 0);
  // rascunhos continuam sendo validados mesmo com falha de arquivo (PINADO)
  assert.equal(env.admin.calls("registration_drafts", "update").length, 1);
});

test("transferência: anexos do acolhimento de plano vão com a nota própria e 'guia' vira autorização", async () => {
  transferSetup();
  env.admin.on("insurance_intake_leads", "select", { data: [{ id: "l1" }] });
  env.admin.on("insurance_intake_lead_files", "select", {
    data: [
      { id: "i1", storage_path: "intake/l1/guia.pdf", kind: "guia", mime_type: "application/pdf", document_id: null, twilio_media_url: "https://m/9" },
      { id: "i2", storage_path: "intake/l1/ok.pdf", kind: "carteirinha", mime_type: "application/pdf", document_id: "x", twilio_media_url: null },
    ],
  });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 1);
  const d = docInserts()[0].payload as Record<string, unknown>;
  assert.equal(d.category, "autorizacao");
  assert.equal(d.note, "Enviado no acolhimento de plano de saúde");
  assert.deepEqual(filterOf(env.admin.calls("insurance_intake_leads", "select")[0], "or"), [`phone_e164.ilike.%99990000%,patient_id.eq.${PID}`]);
  assert.deepEqual(env.admin.calls("insurance_intake_lead_files", "update")[0].payload, { document_id: d.id });
  // acolhimento NÃO altera o status de nenhum rascunho
  assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
});

test("transferência: telefone curto (<8 dígitos) ignora rascunhos e acolhimento, mas ainda copia mídias das mensagens", async () => {
  transferSetup({ phone: "123" });
  env.admin.on("messages", "select", { data: [{ id: "m1", body: "foto", media_url: "https://m/1", sent_at: "2026-11-20T10:00:00Z" }] });
  am.download = async () => pdf;
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 1);
  assert.equal(env.admin.calls("registration_drafts").length, 0);
  assert.equal(env.admin.calls("insurance_intake_leads").length, 0);
});

test("transferência: mídia das mensagens vira documento com categoria pela palavra-chave, data da mensagem e caminho próprio", async () => {
  transferSetup();
  const bodies: [string | null, string][] = [
    ["segue o laudo", "laudo"],
    ["diagnostico do neuro", "laudo"],
    ["relatorio da escola", "laudo"],
    ["pedido do medico", "pedido_medico"],
    ["encaminhamento", "pedido_medico"],
    ["carteirinha do plano", "carteirinha"],
    ["cartao", "carteirinha"],
    ["termo lgpd assinado", "termo"],
    ["olha isso", "outro"],
    [null, "outro"],
    ["laudo e pedido", "laudo"], // a ordem das regras decide: laudo vence
    ["pedido e carteirinha", "pedido_medico"],
  ];
  env.admin.on("messages", "select", {
    data: bodies.map(([body, _c], i) => ({ id: `m${i}`, body, media_url: `https://m/${i}`, sent_at: "2026-11-20T10:00:00Z" })),
  });
  am.download = async () => pdf;
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, bodies.length);
  const docs = docInserts().map((c) => c.payload as Record<string, unknown>);
  assert.deepEqual(docs.map((d) => d.category), bodies.map(([, c]) => c));
  assert.equal(docs[0].uploaded_at, "2026-11-20T10:00:00Z");
  assert.equal(docs[0].note, "Anexo enviado pelo responsável no WhatsApp");
  const up = env.admin.storageLog.filter((s) => s.op === "upload")[0];
  assert.equal(up.args[0], `${PID}/${docs[0].id}/whatsapp_m0_${NOW_MS}.pdf`);
  assert.deepEqual(up.args[2], { contentType: "application/pdf", upsert: false });
  const q = env.admin.calls("messages", "select")[0];
  assert.deepEqual(filterOf(q, "eq"), ["conversation_id", CID]);
  assert.deepEqual(filterOf(q, "not"), ["media_url", "is", null]);
  assert.deepEqual(filterOf(q, "order"), ["sent_at", { ascending: true }]);
});

test("transferência: várias URLs na mesma mensagem, só http(s), duplicadas e já cobertas pelo rascunho são puladas", async () => {
  transferSetup();
  env.admin.on("registration_drafts", "select", { data: [{ id: "d1" }] });
  env.admin.on("registration_draft_files", "select", {
    data: [{ id: "f1", storage_path: "a/1.pdf", mime_type: "application/pdf", detected_type: "laudo", document_id: null, twilio_media_url: "https://m/coberta" }],
  });
  env.admin.on("messages", "select", {
    data: [
      { id: "m1", body: "x", media_url: "https://m/coberta https://m/a,https://m/b ftp://m/c lixo", sent_at: null },
      { id: "m2", body: "x", media_url: "https://m/a", sent_at: null },
    ],
  });
  am.download = async () => pdf;
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.deepEqual(am.downloadCalls, ["https://m/a", "https://m/b"]);
  assert.equal(r.documentsTransferred, 3); // 1 do rascunho + 2 das mensagens
  // sem sent_at na mensagem, uploaded_at vem do relógio
  assert.equal((docInserts()[1].payload as { uploaded_at: string }).uploaded_at, NOW_ISO);
});

test("transferência: download vazio, falha de upload ou de registro contam como falha e o registro remove o arquivo", async () => {
  transferSetup();
  env.admin.on("messages", "select", {
    data: [
      { id: "m1", body: "", media_url: "https://m/1", sent_at: null },
      { id: "m2", body: "", media_url: "https://m/2", sent_at: null },
      { id: "m3", body: "", media_url: "https://m/3", sent_at: null },
    ],
  });
  am.download = async (u) => (u.endsWith("/1") ? null : pdf);
  env.admin.storageErrors.set("upload", null);
  let up = 0;
  const fromOrig = env.admin.storage.from;
  env.admin.storage.from = (bucket: string) => {
    const base = fromOrig(bucket);
    return { ...base, upload: async (...args: unknown[]) => (up++ === 0 ? { error: { message: "cheio" } } : base.upload(...args)) };
  };
  env.admin.on("documents", "insert", { error: { message: "check" } });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.documentsTransferred, 0);
  assert.equal(r.warning, "3 arquivo(s) da conversa não foram anexados ao prontuário — envie-os pela ficha do paciente.");
  assert.equal(env.admin.storageLog.filter((s) => s.op === "remove").length, 1);
});

test("transferência: exceção inesperada vira 1 falha e o cadastro segue com aviso", async () => {
  transferSetup();
  env.admin.on("twilio_conversations", "select", () => {
    throw new Error("rede");
  });
  const r = await A.registerLeadAsInteressado(CID, lead());
  assert.ok(r.success);
  assert.equal(r.warning, "1 arquivo(s) da conversa não foram anexados ao prontuário — envie-os pela ficha do paciente.");
});

// ───────────────────────── extractLeadInfoFromChat ─────────────────────────

const withConv = (over: Record<string, unknown> = {}) =>
  env.server.on("twilio_conversations", "select", { data: { id: CID, phone_number: PHONE, contact_name: "Ana (WhatsApp)", ...over } });
const msgsDesc = (...m: Record<string, unknown>[]) => env.server.on("messages", "select", { data: m });
const inb = (body: string | null, over: Record<string, unknown> = {}) => ({ sender_type: "contact", direction: "inbound", body, media_url: null, sent_at: "t", ...over });
const out = (body: string) => ({ sender_type: "agent", direction: "outbound", body, media_url: null, sent_at: "t" });
const aiJson = (o: Record<string, unknown>) => (am.llmResult = { success: true, text: JSON.stringify(o) });

test("extrair: conversa inexistente", async () => {
  assert.deepEqual(await A.extractLeadInfoFromChat(CID), { success: false, error: "Conversa não encontrada." });
});

test("extrair: contato marcado 'não é paciente' não chama IA, não lê mensagens nem cria rascunho", async () => {
  withConv();
  am.nonPatient = { id: "m", reason: "Só dúvida", markedAt: "x" };
  const r = await A.extractLeadInfoFromChat(CID);
  assert.deepEqual(r, { success: true, notApplicable: "nao_paciente", nonPatientReason: "Só dúvida", data: undefined, draft: null });
  assert.equal(env.server.calls("messages").length, 0);
  assert.equal(am.llmCalls.length, 0);
  assert.equal(am.draftBotCalls.length, 0);
});

test("extrair: currículo/emprego não usa IA nem rascunho; só mensagens do contato contam", async () => {
  withConv();
  msgsDesc(inb("Boa tarde, gostaria de enviar meu currículo"), out("Olá!"));
  const r = await A.extractLeadInfoFromChat(CID);
  assert.deepEqual(r, { success: true, notApplicable: "emprego", data: undefined, draft: null });
  assert.equal(am.llmCalls.length, 0);
  assert.equal(env.server.calls("registration_drafts").length, 0);
  // a palavra dita pela clínica (outbound) não marca como emprego
  resetEnv();
  withConv();
  msgsDesc(out("Você quer enviar currículo?"), inb("quero agendar para meu filho"));
  am.llmConfigured = false;
  const r2 = await A.extractLeadInfoFromChat(CID);
  assert.equal((r2 as { notApplicable?: string }).notApplicable, undefined);
});

test("extrair: lê as 80 últimas mensagens (mais novas primeiro no banco)", async () => {
  withConv();
  am.llmConfigured = false;
  await A.extractLeadInfoFromChat(CID);
  const q = env.server.calls("messages", "select")[0];
  assert.deepEqual(filterOf(q, "order"), ["sent_at", { ascending: false }]);
  assert.deepEqual(filterOf(q, "limit"), [80]);
});

test("extrair sem IA configurada ou sem mensagens: devolve os padrões e não grava rascunho", async () => {
  withConv();
  msgsDesc(inb("oi"));
  am.llmConfigured = false;
  const r = await A.extractLeadInfoFromChat(CID);
  assert.deepEqual(r, {
    success: true,
    data: {
      fullName: "",
      birthDate: "",
      guardianName: "Ana (WhatsApp)",
      guardianPhone: "(11) 99999-0000",
      guardianEmail: "",
      guardianRelationship: "Mãe",
      origin: "WhatsApp",
      chiefComplaint: "",
    },
    draft: null,
  });
  assert.equal(am.llmCalls.length, 0);
  // o nome do contato sozinho não justifica criar rascunho
  assert.equal(am.draftBotCalls.length, 0);
  assert.equal(env.admin.log.length, 0);

  resetEnv();
  withConv({ contact_name: null });
  const r2 = await A.extractLeadInfoFromChat(CID); // sem mensagens
  assert.ok(r2.success && "data" in r2 && r2.data?.guardianName === "");
  assert.equal(am.llmCalls.length, 0);
});

test("extrair com IA: monta a transcrição em ordem cronológica e chama o modelo em modo JSON", async () => {
  withConv();
  msgsDesc(out("Qual o nome dela?"), inb("Maria, 4 anos"));
  // o banco devolve do mais novo para o mais antigo; a transcrição precisa sair na ordem inversa
  env.server.on("messages", "select", { data: [inb("Maria, 4 anos"), out("Qual o nome dela?")] });
  aiJson({});
  await A.extractLeadInfoFromChat(CID);
  assert.equal(am.llmCalls.length, 1);
  const call = am.llmCalls[0] as { prompt: string; temperature: number; jsonMode: boolean; feature: string };
  assert.equal(call.temperature, 0.1);
  assert.equal(call.jsonMode, true);
  assert.equal(call.feature, "pre_cadastro_conversa");
  assert.ok(call.prompt.indexOf("[Atendente/Bot]: Qual o nome dela?") < call.prompt.indexOf("[Contato/Responsável]: Maria, 4 anos"));
  assert.ok(call.prompt.includes(`Telefone: ${PHONE}`));
  assert.ok(call.prompt.includes("Contato WhatsApp Registrado: Ana (WhatsApp)"));
});

test("extrair com IA: sanitiza cada campo (data inválida, relação/origem fora da lista, e-mail inválido)", async () => {
  withConv();
  msgsDesc(inb("oi"));
  aiJson({
    fullName: "  Maria Silva ",
    birthDate: "10/05/2020",
    guardianName: " Ana Paula ",
    guardianPhone: " 11 98888-7777 ",
    guardianEmail: "ANA@Mail.com",
    guardianRelationship: "Madrasta",
    origin: "TikTok",
    chiefComplaint: " atraso na fala ",
  });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "data" in r);
  assert.deepEqual(r.data, {
    fullName: "Maria Silva",
    birthDate: "",
    guardianName: "Ana Paula",
    guardianPhone: "11 98888-7777",
    guardianEmail: "ana@mail.com",
    guardianRelationship: "Mãe",
    origin: "WhatsApp",
    chiefComplaint: "atraso na fala",
  });
  // valores válidos passam; e-mail inválido some; nulos caem nos padrões do contato
  resetEnv();
  withConv();
  msgsDesc(inb("oi"));
  aiJson({ fullName: null, birthDate: "2020-05-10", guardianName: null, guardianPhone: null, guardianEmail: "sem-arroba", guardianRelationship: "Avó/Avô", origin: "Instagram", chiefComplaint: null });
  const r2 = await A.extractLeadInfoFromChat(CID);
  assert.ok(r2.success && "data" in r2);
  assert.deepEqual(r2.data, {
    fullName: "",
    birthDate: "2020-05-10",
    guardianName: "Ana (WhatsApp)",
    guardianPhone: "(11) 99999-0000",
    guardianEmail: "",
    guardianRelationship: "Avó/Avô",
    origin: "Instagram",
    chiefComplaint: "",
  });
});

test("extrair com IA: aceita JSON cercado de texto; JSON quebrado ou erro/falha da IA mantém os padrões", async () => {
  withConv();
  msgsDesc(inb("oi"));
  am.llmResult = { success: true, text: 'Aqui está:\n```json\n{"fullName":"Bia"}\n```' };
  let r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.fullName, "Bia");

  for (const mode of ["quebrado", "falha", "lanca", "vazio"]) {
    resetEnv();
    withConv();
    msgsDesc(inb("oi"));
    if (mode === "quebrado") am.llmResult = { success: true, text: "{fullName: Bia," + "}" };
    if (mode === "falha") am.llmResult = { success: false };
    if (mode === "lanca") am.llmThrows = new Error("cota");
    if (mode === "vazio") am.llmResult = { success: true, text: "" };
    r = await A.extractLeadInfoFromChat(CID);
    assert.ok(r.success && "data" in r, mode);
    assert.equal(r.data?.fullName, "", mode);
    assert.equal(r.data?.guardianName, "Ana (WhatsApp)", mode);
  }
  am.llmThrows = null;
  // PINADO: texto sem JSON algum (sem chaves) vira objeto vazio e sobrescreve os padrões do contato com vazios/defaults.
  resetEnv();
  withConv();
  msgsDesc(inb("oi"));
  am.llmResult = { success: true, text: "não sei" };
  r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.guardianName, "Ana (WhatsApp)");
  assert.equal(r.data?.guardianPhone, "(11) 99999-0000");
  assert.equal(r.data?.guardianRelationship, "Mãe");
});

test("extrair: grava a extração útil do chat no rascunho (cria se não existe) e revalida Pendências", async () => {
  withConv();
  msgsDesc(inb("minha filha Maria nasceu em 2020"));
  aiJson({ fullName: "Maria", birthDate: "2020-05-10", chiefComplaint: "fala" });
  am.draftBotResult = { id: "dNovo", created: true };
  env.admin.on("registration_drafts", "select", { data: { extracted: null } });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success);
  assert.deepEqual(am.draftBotCalls, [[PHONE, { status: "extracted" }]]);
  const upd = env.admin.calls("registration_drafts", "update")[0];
  assert.deepEqual(filterOf(upd, "eq"), ["id", "dNovo"]);
  const ex = (upd.payload as { extracted: { patient: Record<string, unknown>; guardian: Record<string, unknown> } }).extracted;
  assert.equal(ex.patient.full_name, "Maria");
  assert.equal(ex.patient.birth_date, "2020-05-10");
  assert.equal(ex.patient.complaint_hint, "fala");
  assert.equal(ex.guardian.relationship, "mae");
  assert.deepEqual(env.revalidated, ["/recepcao/pacientes/pendencias"]);
});

test("extrair: o que já está no rascunho (documento/bot) NÃO é sobrescrito pelo chat", async () => {
  withConv();
  msgsDesc(inb("oi"));
  aiJson({ fullName: "Nome do chat", birthDate: "2019-01-01" });
  am.draftBotResult = { id: "d9", created: false };
  env.admin.on("registration_drafts", "select", { data: { extracted: { patient: { full_name: "Nome do documento" } } } });
  await A.extractLeadInfoFromChat(CID);
  const ex = (env.admin.calls("registration_drafts", "update")[0].payload as { extracted: { patient: Record<string, unknown> } }).extracted;
  assert.equal(ex.patient.full_name, "Nome do documento");
  assert.equal(ex.patient.birth_date, "2019-01-01");
});

test("extrair: falha ao gravar no rascunho não derruba a resposta nem revalida; exceção também é engolida", async () => {
  withConv();
  msgsDesc(inb("oi"));
  aiJson({ fullName: "Maria" });
  env.admin.on("registration_drafts", "update", { error: { message: "rls" } });
  let r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success);
  assert.deepEqual(env.revalidated, []);

  resetEnv();
  withConv();
  msgsDesc(inb("oi"));
  aiJson({ fullName: "Maria" });
  am.draftBotResult = null; // não conseguiu criar o rascunho
  r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success);
  assert.equal(env.admin.calls("registration_drafts").length, 0);

  resetEnv();
  withConv();
  msgsDesc(inb("oi"));
  aiJson({ fullName: "Maria" });
  env.admin.on("registration_drafts", "select", () => {
    throw new Error("boom");
  });
  r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success);
});

// rascunho aberto (carregado sob demanda)

const draftRow = (over: Record<string, unknown> = {}) => ({ id: "d1", status: "extracted", extracted: null, ...over });
const docExtraction = (over: { name?: string | null; birth?: string | null; gname?: string | null; gemail?: string | null; rel?: string | null; hint?: string | null } = {}) => ({
  patient: { full_name: over.name ?? null, birth_date: over.birth ?? null, complaint_hint: over.hint ?? null },
  guardian: { full_name: over.gname ?? null, email: over.gemail ?? null, relationship: over.rel ?? null },
});

test("rascunho aberto: busca o mais recente nos estados abertos e lista os arquivos; 'aguardando extração' quando não há leitura", async () => {
  withConv();
  am.llmConfigured = false;
  env.server.on("registration_drafts", "select", { data: draftRow() });
  env.server.on("registration_draft_files", "select", { data: [{ id: "f1", original_name: "rg.jpg", mime_type: "image/jpeg", detected_type: "rg" }] });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "draft" in r);
  assert.deepEqual(r.draft, { id: "d1", status: "extracted", files: [{ id: "f1", originalName: "rg.jpg", mimeType: "image/jpeg", detectedType: "rg" }], awaitingExtraction: true });
  const q = env.server.calls("registration_drafts", "select")[0];
  assert.deepEqual(filterOf(q, "eq"), ["source_phone", PHONE]);
  assert.deepEqual(filterOf(q, "in"), ["status", ["pending", "processing", "extracted", "failed"]]);
  assert.deepEqual(filterOf(q, "order"), ["created_at", { ascending: false }]);
  assert.equal(am.processCalls.length, 0);
});

test("rascunho pending/failed é processado na hora e relido; falha na extração não esconde os arquivos", async () => {
  for (const status of ["pending", "failed"]) {
    resetEnv();
    resetAtendimentoMocks();
    withConv();
    am.llmConfigured = false;
    env.server.queue("registration_drafts", "select", { data: draftRow({ status }) }, { data: draftRow({ status: "extracted", extracted: docExtraction({ name: "Maria" }) }) });
    const r = await A.extractLeadInfoFromChat(CID);
    assert.deepEqual(am.processCalls, [{ draftId: "d1" }], status);
    assert.ok(r.success && "draft" in r);
    assert.equal(r.draft?.status, "extracted");
    assert.equal(r.draft?.awaitingExtraction, false);
    assert.equal((r as { data: { fullName: string } }).data.fullName, "Maria");
  }
  resetEnv();
  resetAtendimentoMocks();
  withConv();
  am.llmConfigured = false;
  am.processThrows = new Error("sem GEMINI_API_KEY");
  env.server.on("registration_drafts", "select", { data: draftRow({ status: "pending" }) });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "draft" in r);
  assert.equal(r.draft?.status, "pending");
  assert.equal(r.draft?.awaitingExtraction, true);
});

test("documento com nome E nascimento válidos dispensa a IA do chat; só o e-mail é pego por regex", async () => {
  withConv();
  msgsDesc(inb("meu e-mail é Mae.Silva@Gmail.com, obrigada"));
  env.server.on("registration_drafts", "select", { data: draftRow({ extracted: docExtraction({ name: "Maria Doc", birth: "2020-05-10", hint: "fala" }) }) });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.equal(am.llmCalls.length, 0);
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.fullName, "Maria Doc");
  assert.equal(r.data?.birthDate, "2020-05-10");
  assert.equal(r.data?.guardianEmail, "mae.silva@gmail.com");
  assert.equal(r.data?.chiefComplaint, "fala");
});

test("documento com só o nome NÃO dispensa a IA; documento vence o chat em nome/nascimento, chat vence em responsável/queixa", async () => {
  withConv();
  msgsDesc(inb("oi"));
  env.server.on("registration_drafts", "select", { data: draftRow({ extracted: docExtraction({ name: "Maria Doc", gname: "Responsável Doc", gemail: "DOC@x.com", rel: "pai", hint: "queixa doc" }) }) });
  aiJson({ fullName: "Nome Chat", birthDate: "2018-02-02", guardianName: "Ana Chat", chiefComplaint: "queixa chat" });
  const r = await A.extractLeadInfoFromChat(CID);
  assert.equal(am.llmCalls.length, 1);
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.fullName, "Maria Doc");
  assert.equal(r.data?.birthDate, "2018-02-02"); // documento sem nascimento: fica o do chat
  assert.equal(r.data?.guardianName, "Ana Chat");
  assert.equal(r.data?.guardianRelationship, "Mãe"); // há nome do chat: parentesco do documento é ignorado
  assert.equal(r.data?.chiefComplaint, "queixa chat");
  assert.equal(r.data?.guardianEmail, "doc@x.com");
});

test("documento preenche responsável e parentesco quando o chat não trouxe nome do responsável", async () => {
  withConv({ contact_name: null });
  msgsDesc(inb("oi"));
  env.server.on("registration_drafts", "select", { data: draftRow({ extracted: docExtraction({ gname: "Pai Doc", rel: "avo" }) }) });
  aiJson({});
  const r = await A.extractLeadInfoFromChat(CID);
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.guardianName, "Pai Doc");
  assert.equal(r.data?.guardianRelationship, "Avó/Avô");
});

test("sem leitura do rascunho: baixa as 5 últimas mídias, só tipos aceitos, e manda numa única chamada multimodal", async () => {
  withConv();
  const media = (n: number) => inb(`m${n}`, { media_url: `https://m/${n}` });
  msgsDesc(...[8, 7, 6, 5, 4, 3, 2, 1].map(media)); // do mais novo para o mais antigo
  aiJson({});
  am.download = async (u) => (u.endsWith("/7") ? { buffer: Buffer.from("t"), mime: "text/plain" } : { buffer: Buffer.from("abc"), mime: u.endsWith("/6") ? "image/png" : "application/pdf" });
  am.extractionResult = { success: true, result: docExtraction({ name: "Maria Arquivo" }) };
  const r = await A.extractLeadInfoFromChat(CID);
  assert.deepEqual(am.downloadCalls.sort(), ["https://m/4", "https://m/5", "https://m/6", "https://m/7", "https://m/8"]);
  assert.equal(am.extractionCalls.length, 1);
  const [files, insurers, opts] = am.extractionCalls[0] as [{ base64: string; mimeType: string; index: number }[], unknown[], { guardianMessage?: string }];
  assert.equal(files.length, 4); // text/plain descartado
  assert.deepEqual(files.map((f) => f.index), [0, 1, 2, 3]);
  assert.equal(files[0].base64, Buffer.from("abc").toString("base64"));
  assert.deepEqual(insurers, []);
  assert.ok(opts.guardianMessage?.includes("[Contato/Responsável]: m8"));
  assert.ok(r.success && "data" in r);
  assert.equal(r.data?.fullName, "Maria Arquivo");
});

test("sem leitura do rascunho: extração de arquivos que falha, não devolve nada ou lança é ignorada", async () => {
  for (const mode of ["falha", "lanca", "semArquivo"]) {
    resetEnv();
    resetAtendimentoMocks();
    withConv();
    msgsDesc(inb("oi", { media_url: "https://m/1" }));
    aiJson({});
    am.download = async () => (mode === "semArquivo" ? null : pdf);
    if (mode === "lanca") am.extractionThrows = new Error("gemini");
    am.extractionResult = { success: false };
    const r = await A.extractLeadInfoFromChat(CID);
    assert.ok(r.success && "data" in r, mode);
    assert.equal(r.data?.fullName, "", mode);
    assert.equal(am.extractionCalls.length, mode === "semArquivo" ? 0 : 1, mode);
  }
});

test("com leitura do rascunho, NÃO baixa mídia de novo do Twilio", async () => {
  withConv();
  msgsDesc(inb("oi", { media_url: "https://m/1" }));
  aiJson({});
  env.server.on("registration_drafts", "select", { data: draftRow({ extracted: docExtraction({ name: "X" }) }) });
  await A.extractLeadInfoFromChat(CID);
  assert.equal(am.downloadCalls.length, 0);
});

// ───────────────────────── openLeadPendency / getLeadDraftByConversationId ─────────────────────────

const BLOCKED = 'Contato marcado como "não é paciente". Desfaça a marcação no painel ao lado para tratá-lo como lead.';

test("openLeadPendency: validações, bloqueio por 'não é paciente' e criação do rascunho pendente", async () => {
  assert.deepEqual(await A.openLeadPendency(CID), { success: false, error: "Conversa não encontrada." });
  withConv({ phone_number: "" });
  assert.deepEqual(await A.openLeadPendency(CID), { success: false, error: "Contato sem telefone." });
  withConv();
  am.nonPatient = { id: "m", reason: "x", markedAt: "y" };
  assert.deepEqual(await A.openLeadPendency(CID), { success: false, error: BLOCKED });
  assert.equal(am.draftBotCalls.length, 0);
  am.nonPatient = null;
  am.draftBotResult = null;
  assert.deepEqual(await A.openLeadPendency(CID), { success: false, error: "Não foi possível abrir a pendência deste contato." });
  am.draftBotResult = { id: "dX", created: true };
  assert.deepEqual(await A.openLeadPendency(CID), { success: true, draftId: "dX" });
  assert.deepEqual(am.draftBotCalls.at(-1), [PHONE, { status: "pending" }]);
  assert.deepEqual(env.revalidated, ["/recepcao/pacientes/pendencias"]);
});

test("getLeadDraftByConversationId: mesmas guardas, abre/cria o rascunho e devolve a visão completa", async () => {
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: false, error: "Conversa não encontrada." });
  withConv({ phone_number: null });
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: false, error: "Contato sem telefone." });
  withConv();
  am.nonPatient = { id: "m", reason: "x", markedAt: "y" };
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: false, error: BLOCKED });
  am.nonPatient = null;
  am.draftBotResult = null;
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: false, error: "Não foi possível abrir a pendência deste contato." });
  am.draftBotResult = { id: "dX", created: false };
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: false, error: "Não foi possível carregar as pendências do contato." });
  am.singleDraft = { id: "dX", rows: 1 };
  assert.deepEqual(await A.getLeadDraftByConversationId(CID), { success: true, draft: { id: "dX", rows: 1 } });
  assert.deepEqual(am.singleDraftCalls.at(-1), ["dX", "c0000000-0000-0000-0000-000000000001"]);
  assert.deepEqual(env.revalidated, []); // não revalida
});
