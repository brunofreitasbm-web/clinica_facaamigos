// Caracterização de app/recepcao/agenda/session-actions.ts, coupon-actions.ts e chegadas/actions.ts.
// Trava o que o código faz HOJE (não corrige nada). Sem banco, sem rede, sem relógio real.
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, installCommonMocks, filterOf, type Call, type Result } from "./helpers/recepcao-actions-fake.ts";

const NOW_ISO = "2026-11-28T15:00:00.000Z"; // 12:00 em São Paulo
const slotArgs: unknown[] = [];
const npsCalls: unknown[][] = [];
let npsThrows = false;

let S: typeof import("@/app/recepcao/agenda/session-actions");
let C: typeof import("@/app/recepcao/agenda/coupon-actions");
let CH: typeof import("@/app/recepcao/chegadas/actions");
let consoleError: ReturnType<typeof mock.method>;

before(async () => {
  installCommonMocks();
  mock.module("@/lib/available-slots", {
    namedExports: {
      computeAvailableSlots: async (_s: unknown, opts: unknown) => {
        slotArgs.push(opts);
        return [{ startsAt: "x" }];
      },
    },
  });
  mock.module("@/lib/nps-dispatch", {
    namedExports: {
      dispatchAnamneseNps: async (...args: unknown[]) => {
        npsCalls.push(args);
        if (npsThrows) throw new Error("nps fora do ar");
      },
    },
  });
  S = await import("@/app/recepcao/agenda/session-actions");
  C = await import("@/app/recepcao/agenda/coupon-actions");
  CH = await import("@/app/recepcao/chegadas/actions");
});

beforeEach(() => {
  resetEnv();
  slotArgs.length = 0;
  npsCalls.length = 0;
  npsThrows = false;
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW_ISO) });
  consoleError = mock.method(console, "error", () => {});
});

afterEach(() => {
  mock.timers.reset();
  consoleError.mock.restore();
});

after(() => mock.reset());

type ApptData = {
  basic?: unknown;
  warn?: unknown;
  patientStart?: unknown;
  count?: number;
  day?: unknown[];
  extra?: (call: Call) => Result | undefined;
};

/** Responde cada SELECT em `appointments` conforme as colunas pedidas. */
function appts(d: ApptData) {
  return (call: Call): Result => {
    const cols = call.columns ?? "";
    const o = d.extra?.(call);
    if (o) return o;
    if (cols === "id, status, checkin_at") return { data: d.basic };
    if (cols.startsWith("authorization_id, starts_at")) return { data: d.warn };
    if (cols === "patient_id, starts_at") return { data: d.patientStart };
    if ((call.selectOpts as { head?: boolean } | undefined)?.head) return { count: d.count ?? 0 };
    if (cols.startsWith("id, starts_at, ends_at")) return { data: d.day ?? [] };
    return { data: d.basic };
  };
}

const dayRow = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  starts_at: "2026-11-28T17:00:00Z",
  ends_at: "2026-11-28T17:50:00Z",
  discipline: "fono",
  status: "agendada",
  checkin_at: null,
  is_provisional: false,
  is_evaluation: false,
  authorization_id: "auth-1",
  rooms: { name: "Sala 1" },
  therapist: { full_name: "Ana" },
  patients: { full_name: "Joãozinho" },
  authorizations: {
    status: "ativa",
    valid_from: "2026-01-01",
    valid_to: "2026-12-31",
    sessions_used: 1,
    sessions_authorized: 10,
    password_valid_until: null,
  },
  ...over,
});

function fd(obj: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}

// ───────────────────────── checkIn ─────────────────────────

test("checkIn: sessão inexistente", async () => {
  const r = await S.checkIn("a1");
  assert.deepEqual(r, { success: false, error: "Sessão não encontrada." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
});

test("checkIn: só aceita agendada/confirmada", async () => {
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "realizada", checkin_at: null } }));
  const r = await S.checkIn("a1");
  assert.deepEqual(r, { success: false, error: "Só é possível fazer check-in de sessão agendada ou confirmada." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
});

test("checkIn: check-in duplicado é recusado", async () => {
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "confirmada", checkin_at: "2026-11-28T14:00:00Z" } }));
  const r = await S.checkIn("a1");
  assert.deepEqual(r, { success: false, error: "Check-in já registrado." });
});

test("checkIn: feliz grava checkin_at, devolve aviso de guia e cupom, revalida as duas rotas", async () => {
  env.server.on(
    "appointments",
    "select",
    appts({
      basic: { id: "a1", status: "agendada", checkin_at: null },
      warn: {
        authorization_id: "auth-1",
        starts_at: "x",
        is_provisional: false,
        is_evaluation: false,
        authorizations: { status: "ativa", valid_from: "2026-01-01", valid_to: "2026-12-31", sessions_used: 10, sessions_authorized: 10, password_valid_until: null },
      },
      patientStart: { patient_id: "p1", starts_at: "x" },
      count: 1,
      day: [dayRow({ checkin_at: NOW_ISO })],
    }),
  );
  env.server.on("clinics", "select", { data: { name: "Clínica X" } });
  const r = await S.checkIn("a1");
  assert.equal(r.success, true);
  assert.ok(r.success);
  assert.equal(r.warning, "Guia sem sessões restantes.");
  assert.equal(r.coupon?.patientName, "Joãozinho");
  assert.equal(r.coupon?.clinicName, "Clínica X");
  assert.equal(r.coupon?.checkinTimeLabel, "12:00");
  assert.equal(r.coupon?.dateLabel, "28/11/2026");
  const upd = env.server.calls("appointments", "update");
  assert.equal(upd.length, 1);
  assert.deepEqual(upd[0].payload, { checkin_at: NOW_ISO });
  assert.deepEqual(filterOf(upd[0], "eq"), ["id", "a1"]);
  assert.deepEqual(env.revalidated, ["/recepcao/agenda", "/recepcao"]);
});

test("checkIn: o aviso de guia é calculado ANTES de gravar o check-in", async () => {
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: null }));
  await S.checkIn("a1");
  const idxWarn = env.server.log.findIndex((c) => c.columns?.startsWith("authorization_id, starts_at"));
  const idxUpd = env.server.log.findIndex((c) => c.op === "update");
  assert.ok(idxWarn >= 0 && idxUpd > idxWarn);
});

test("checkIn: sem guia vinculada devolve aviso mas NÃO bloqueia; provisória/avaliação não avisam", async () => {
  const mk = (over: object) => ({ authorization_id: null, starts_at: "x", is_provisional: false, is_evaluation: false, authorizations: null, ...over });
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: mk({}), count: 0 }));
  let r = await S.checkIn("a1");
  assert.ok(r.success);
  assert.equal(r.warning, "Sessão sem guia de plano de saúde vinculada.");

  resetEnv();
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: mk({ is_provisional: true }), count: 0 }));
  r = await S.checkIn("a1");
  assert.ok(r.success);
  assert.equal(r.warning, undefined);

  resetEnv();
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: mk({ is_evaluation: true }), count: 0 }));
  r = await S.checkIn("a1");
  assert.ok(r.success);
  assert.equal(r.warning, undefined);
});

test("checkIn: guia vencida/inativa/fora da vigência/senha vencida geram o aviso certo", async () => {
  const mk = (auth: object) => ({
    authorization_id: "g",
    starts_at: "x",
    is_provisional: false,
    is_evaluation: false,
    authorizations: { status: "ativa", valid_from: "2026-01-01", valid_to: "2026-12-31", sessions_used: 0, sessions_authorized: 5, password_valid_until: null, ...auth },
  });
  const cases: [object, string][] = [
    [{ status: "encerrada" }, "Guia vinculada não está mais ativa."],
    [{ valid_to: "2026-11-27" }, "Sessão fora da vigência da guia."],
    [{ valid_from: "2026-11-29" }, "Sessão fora da vigência da guia."],
    [{ password_valid_until: "2026-11-27" }, "Senha de autorização da guia está vencida."],
  ];
  for (const [auth, msg] of cases) {
    resetEnv();
    env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: mk(auth), count: 0 }));
    const r = await S.checkIn("a1");
    assert.ok(r.success);
    assert.equal(r.warning, msg);
  }
  // guia no último dia de vigência e senha válida hoje: sem aviso
  resetEnv();
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null }, warn: mk({ valid_to: "2026-11-28", password_valid_until: "2026-11-28" }), count: 0 }));
  const ok = await S.checkIn("a1");
  assert.ok(ok.success);
  assert.equal(ok.warning, undefined);
});

test("checkIn: erro ao gravar devolve mensagem amigável, sem cupom nem revalidação", async () => {
  env.server.on("appointments", "select", appts({ basic: { id: "a1", status: "agendada", checkin_at: null } }));
  env.server.on("appointments", "update", { error: { message: "boom" } });
  const r = await S.checkIn("a1");
  assert.deepEqual(r, { success: false, error: "Não foi possível registrar o check-in. Tente de novo." });
  assert.equal(env.server.calls("checkin_coupon_settings").length, 0);
  assert.deepEqual(env.revalidated, []);
});

// ───────────────────────── cupom automático ─────────────────────────

const settingsRow = (over: object = {}) => ({
  enabled: true,
  trigger_mode: "primeiro",
  paper_width_mm: 80,
  header_text: null,
  footer_text: null,
  show_logo: true,
  show_clinic_name: true,
  show_patient_name: true,
  show_ticket_label: true,
  show_checkin_time: true,
  show_room: true,
  show_discipline: true,
  show_therapist: true,
  show_time_range: true,
  show_warnings: true,
  show_printed_at: true,
  ...over,
});

test("maybeBuildCheckinCoupon: agendamento inexistente devolve null sem consultar settings", async () => {
  const r = await C.maybeBuildCheckinCoupon(env.server as never, "a1");
  assert.equal(r, null);
  assert.equal(env.server.calls("checkin_coupon_settings").length, 0);
});

test("maybeBuildCheckinCoupon: desligado ou modo manual não imprime sozinho", async () => {
  env.server.on("appointments", "select", appts({ patientStart: { patient_id: "p1", starts_at: "x" }, day: [dayRow()] }));
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ enabled: false }) });
  assert.equal(await C.maybeBuildCheckinCoupon(env.server as never, "a1"), null);
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ trigger_mode: "manual" }) });
  assert.equal(await C.maybeBuildCheckinCoupon(env.server as never, "a1"), null);
});

test("maybeBuildCheckinCoupon: modo 'primeiro' só imprime quando a contagem de check-ins do dia é exatamente 1", async () => {
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow() });
  for (const [count, expectCoupon] of [[0, false], [1, true], [2, false]] as const) {
    env.server.log.length = 0;
    env.server.on("appointments", "select", appts({ patientStart: { patient_id: "p1", starts_at: "x" }, count, day: [dayRow()] }));
    const r = await C.maybeBuildCheckinCoupon(env.server as never, "a1");
    assert.equal(r !== null, expectCoupon, `contagem ${count}`);
  }
  const countCall = env.server.log.find((c) => (c.selectOpts as { head?: boolean } | undefined)?.head);
  assert.ok(countCall);
  assert.deepEqual(filterOf(countCall, "eq"), ["patient_id", "p1"]);
  assert.deepEqual(filterOf(countCall, "not"), ["checkin_at", "is", null]);
  // janela do dia no fuso da clínica
  assert.deepEqual(filterOf(countCall, "gte"), ["starts_at", "2026-11-28T03:00:00.000Z"]);
  assert.deepEqual(filterOf(countCall, "lt"), ["starts_at", "2026-11-29T03:00:00.000Z"]);
});

test("maybeBuildCheckinCoupon: modo 'todos' imprime sem contar; sem settings usa o padrão (ligado, 'primeiro')", async () => {
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ trigger_mode: "todos" }) });
  env.server.on("appointments", "select", appts({ patientStart: { patient_id: "p1", starts_at: "x" }, count: 5, day: [dayRow()] }));
  assert.ok(await C.maybeBuildCheckinCoupon(env.server as never, "a1"));

  resetEnv();
  env.server.on("appointments", "select", appts({ patientStart: { patient_id: "p1", starts_at: "x" }, count: 2, day: [dayRow()] }));
  assert.equal(await C.maybeBuildCheckinCoupon(env.server as never, "a1"), null);
});

test("maybeBuildCheckinCoupon: nunca lança; erro ao montar vira null e log", async () => {
  env.server.on("appointments", "select", () => {
    throw new Error("rede caiu");
  });
  assert.equal(await C.maybeBuildCheckinCoupon(env.server as never, "a1"), null);
});

test("maybeBuildCheckinCoupon: dia sem sessão ativa (só canceladas) devolve null", async () => {
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ trigger_mode: "todos" }) });
  env.server.on("appointments", "select", appts({ patientStart: { patient_id: "p1", starts_at: "x" }, day: [dayRow({ status: "cancelada_familia" })] }));
  assert.equal(await C.maybeBuildCheckinCoupon(env.server as never, "a1"), null);
});

test("cupom: sessões canceladas, remarcadas e faltas ficam fora do roteiro; avisos de guia viram warnings únicos; ordena por horário", async () => {
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ trigger_mode: "todos" }) });
  env.server.on("specialties", "select", { data: [{ value: "fono", label: "Fonoaudiologia" }] });
  env.server.on("checkin_requests", "select", { data: { ticket_label: "A-07" } });
  env.server.on(
    "appointments",
    "select",
    appts({
      patientStart: { patient_id: "p1", starts_at: "x" },
      day: [
        dayRow({ id: "b", starts_at: "2026-11-28T19:00:00Z", ends_at: "2026-11-28T19:50:00Z", authorization_id: null, authorizations: null }),
        dayRow({ id: "a", starts_at: "2026-11-28T17:00:00Z", ends_at: "2026-11-28T17:50:00Z", authorization_id: null, authorizations: null }),
        dayRow({ id: "c", status: "remarcada" }),
        dayRow({ id: "d", status: "falta_familia", starts_at: "2026-11-28T21:00:00Z", ends_at: "2026-11-28T21:50:00Z" }),
      ],
    }),
  );
  const r = await C.maybeBuildCheckinCoupon(env.server as never, "a1");
  assert.ok(r);
  // PINADO: falta_familia também sai do cupom (EXCLUDED_STATUSES = NEGATIVE_STATUSES inclui a falta), embora o comentário do código fale só de cancelada/remarcada.
  assert.equal(r.lines.length, 2);
  assert.deepEqual(r.lines.map((l) => l.timeRange), ["14:00–14:50", "16:00–16:50"]);
  assert.equal(r.lines[0].disciplineLabel, "Fonoaudiologia");
  assert.deepEqual(r.warnings, ["Sessão sem guia de plano de saúde vinculada."]);
  assert.equal(r.ticketLabel, "A-07");
  assert.equal(r.logoUrl, "/brand/facaamigos-horizontal-sem-assinatura.svg");
});

test("getCheckinCoupon: reimpressão manual ignora enabled/modo; sem sessão no dia dá erro claro", async () => {
  env.server.on("checkin_coupon_settings", "select", { data: settingsRow({ enabled: false, trigger_mode: "manual" }) });
  env.server.on("appointments", "select", appts({ day: [dayRow()] }));
  const ok = await C.getCheckinCoupon("p1");
  assert.ok(ok.success);

  resetEnv();
  const empty = await C.getCheckinCoupon("p1");
  assert.deepEqual(empty, { success: false, error: "Nenhuma sessão encontrada para esse paciente hoje." });

  resetEnv();
  env.server.on("appointments", "select", appts({ day: [dayRow()] }));
  await C.getCheckinCoupon("p1", "2026-12-05");
  const dayCall = env.server.log.find((c) => c.columns?.startsWith("id, starts_at, ends_at"));
  assert.ok(dayCall);
  assert.deepEqual(filterOf(dayCall, "gte"), ["starts_at", "2026-12-05T03:00:00.000Z"]);
});

test("getCheckinCoupon: exceção ao montar vira mensagem de erro", async () => {
  env.server.on("clinics", "select", () => {
    throw new Error("x");
  });
  const r = await C.getCheckinCoupon("p1");
  assert.deepEqual(r, { success: false, error: "Não foi possível montar o cupom. Tente de novo." });
});

// ───────────────────────── checkOut ─────────────────────────

const coRow = (over: object = {}) => ({
  id: "a1",
  patient_id: "p1",
  checkin_at: "2026-11-28T14:00:00Z",
  checkout_at: null,
  is_evaluation: false,
  is_provisional: false,
  ...over,
});

test("checkOut: validações de estado", async () => {
  assert.deepEqual(await S.checkOut("a1"), { success: false, error: "Sessão não encontrada." });
  env.server.on("appointments", "select", { data: coRow({ checkin_at: null }) });
  assert.deepEqual(await S.checkOut("a1"), { success: false, error: "Registre o check-in antes do check-out." });
  env.server.on("appointments", "select", { data: coRow({ checkout_at: "2026-11-28T14:50:00Z" }) });
  assert.deepEqual(await S.checkOut("a1"), { success: false, error: "Check-out já registrado." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
});

test("checkOut: sessão comum fecha como realizada, sem tocar paciente nem NPS", async () => {
  env.server.on("appointments", "select", { data: coRow() });
  const r = await S.checkOut("a1");
  assert.deepEqual(r, { success: true });
  const upd = env.server.calls("appointments", "update");
  assert.deepEqual(upd[0].payload, { checkout_at: NOW_ISO, status: "realizada", is_provisional: false });
  assert.equal(env.server.calls("patients").length, 0);
  assert.equal(npsCalls.length, 0);
  assert.deepEqual(env.revalidated, ["/recepcao/agenda", "/recepcao"]);
});

test("checkOut: preserva is_provisional=true gravado na criação", async () => {
  env.server.on("appointments", "select", { data: coRow({ is_provisional: true }) });
  await S.checkOut("a1");
  assert.equal((env.server.calls("appointments", "update")[0].payload as { is_provisional: boolean }).is_provisional, true);
});

test("checkOut: 1ª avaliação vira provisória, marca evaluated_at (só se vazio) e dispara NPS", async () => {
  env.server.on("appointments", "select", { data: coRow({ is_evaluation: true }) });
  const r = await S.checkOut("a1");
  assert.deepEqual(r, { success: true });
  assert.equal((env.server.calls("appointments", "update")[0].payload as { is_provisional: boolean }).is_provisional, true);
  const pu = env.server.calls("patients", "update");
  assert.equal(pu.length, 1);
  assert.deepEqual(pu[0].payload, { evaluated_at: NOW_ISO });
  assert.deepEqual(filterOf(pu[0], "eq"), ["id", "p1"]);
  assert.deepEqual(filterOf(pu[0], "is"), ["evaluated_at", null]);
  assert.deepEqual(npsCalls, [["p1", "a1"]]);
});

test("checkOut: avaliação sem patient_id não mexe em paciente nem NPS", async () => {
  env.server.on("appointments", "select", { data: coRow({ is_evaluation: true, patient_id: null }) });
  assert.deepEqual(await S.checkOut("a1"), { success: true });
  assert.equal(env.server.calls("patients").length, 0);
  assert.equal(npsCalls.length, 0);
});

test("checkOut: erro ao marcar evaluated_at ou ao disparar NPS é engolido e o check-out segue como sucesso", async () => {
  env.server.on("appointments", "select", { data: coRow({ is_evaluation: true }) });
  env.server.on("patients", "update", { error: { message: "rls" } });
  npsThrows = true;
  const r = await S.checkOut("a1");
  assert.deepEqual(r, { success: true });
  assert.equal(npsCalls.length, 1); // NPS ainda é tentado mesmo com evaluated_at falhando
  assert.deepEqual(env.revalidated, ["/recepcao/agenda", "/recepcao"]);
});

test("checkOut: traduz os erros do trigger de guia", async () => {
  env.server.on("appointments", "select", { data: coRow() });
  const cases: [string, string][] = [
    ["sessão exige authorization_id", "Sessão sem autorização vinculada — não é possível fechar."],
    ["autorização não está ativa", "Autorização não está mais ativa."],
    ["sessão fora da vigência", "Sessão fora da vigência da autorização."],
    ["guia sem sessões restantes", "Autorização sem sessões restantes."],
    ["saldo ABA insuficiente", "Saldo das guias ABA não cobre o bloco de 2h (3 sessões)."],
    ["qualquer outra", "Não foi possível fechar a sessão. Tente de novo."],
  ];
  for (const [msg, expected] of cases) {
    env.server.on("appointments", "update", { error: { message: msg } });
    assert.deepEqual(await S.checkOut("a1"), { success: false, error: expected }, msg);
  }
  env.server.on("appointments", "update", { error: {} });
  assert.deepEqual(await S.checkOut("a1"), { success: false, error: "Não foi possível fechar a sessão. Tente de novo." });
  assert.equal(npsCalls.length, 0);
  assert.deepEqual(env.revalidated, []);
});

// ───────────────────────── falta / cancelamento ─────────────────────────

test("markMissedOrCancelled: valida status, motivo e detalhe de 'outro' antes de tocar no banco", async () => {
  assert.deepEqual(await S.markMissedOrCancelled("a1", fd({ target_status: "realizada", reason: "viagem" })), { success: false, error: "Selecione um status válido." });
  assert.deepEqual(await S.markMissedOrCancelled("a1", fd({ target_status: "falta_familia", reason: "xyz" })), { success: false, error: "Selecione um motivo válido." });
  assert.deepEqual(await S.markMissedOrCancelled("a1", fd({ target_status: "falta_familia", reason: "outro", reason_other: "   " })), { success: false, error: "Descreva o motivo." });
  assert.equal(env.server.log.length, 0);
});

test("markMissedOrCancelled: sem login, sessão inexistente ou já fora do estado agendado", async () => {
  const f = fd({ target_status: "cancelada_familia", reason: "viagem" });
  resetEnv({ user: null });
  assert.deepEqual(await S.markMissedOrCancelled("a1", f), { success: false, error: "Sessão expirada. Faça login novamente." });
  resetEnv();
  assert.deepEqual(await S.markMissedOrCancelled("a1", f), { success: false, error: "Sessão não encontrada." });
  env.server.on("appointments", "select", { data: { id: "a1", status: "realizada" } });
  assert.deepEqual(await S.markMissedOrCancelled("a1", f), { success: false, error: "Essa sessão já não pode mais ser cancelada." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
});

test("markMissedOrCancelled: feliz grava status, motivo, quem e quando; 'outro' grava o texto livre", async () => {
  env.server.on("appointments", "select", { data: { id: "a1", status: "confirmada" } });
  assert.deepEqual(await S.markMissedOrCancelled("a1", fd({ target_status: "falta_familia", reason: "transporte", reason_other: "ignorado" })), { success: true });
  let upd = env.server.calls("appointments", "update");
  assert.deepEqual(upd[0].payload, { status: "falta_familia", cancel_reason: "transporte", cancelled_by: "user-1", cancelled_at: NOW_ISO });
  await S.markMissedOrCancelled("a1", fd({ target_status: "remarcada", reason: "outro", reason_other: "  carro quebrou " }));
  upd = env.server.calls("appointments", "update");
  assert.equal((upd[1].payload as { cancel_reason: string }).cancel_reason, "carro quebrou");
  assert.deepEqual(env.revalidated.slice(0, 2), ["/recepcao/agenda", "/recepcao"]);
});

test("markMissedOrCancelled: erro de banco devolve mensagem amigável", async () => {
  env.server.on("appointments", "select", { data: { id: "a1", status: "agendada" } });
  env.server.on("appointments", "update", { error: { message: "x" } });
  assert.deepEqual(await S.markMissedOrCancelled("a1", fd({ target_status: "falta_familia", reason: "viagem" })), { success: false, error: "Não foi possível registrar. Tente de novo." });
  assert.deepEqual(env.revalidated, []);
});

// ───────────────────────── falta automática ─────────────────────────

test("setAutoFaltaReason: validações e só age em falta automática", async () => {
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "x" })), { success: false, error: "Selecione um motivo válido." });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "outro" })), { success: false, error: "Descreva o motivo." });
  resetEnv({ user: null });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "viagem" })), { success: false, error: "Sessão expirada. Faça login novamente." });
  resetEnv();
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "viagem" })), { success: false, error: "Sessão não encontrada." });
  env.server.on("appointments", "select", { data: { id: "a1", status: "falta_familia", auto_marked: false } });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "viagem" })), { success: false, error: "Essa sessão não é uma falta automática pendente de motivo." });
  env.server.on("appointments", "select", { data: { id: "a1", status: "agendada", auto_marked: true } });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "viagem" })), { success: false, error: "Essa sessão não é uma falta automática pendente de motivo." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
});

test("setAutoFaltaReason: feliz grava só motivo e autor (não mexe em status nem cancelled_at)", async () => {
  env.server.on("appointments", "select", { data: { id: "a1", status: "falta_familia", auto_marked: true } });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "outro", reason_other: " gripe " })), { success: true });
  assert.deepEqual(env.server.calls("appointments", "update")[0].payload, { cancel_reason: "gripe", cancelled_by: "user-1" });
  env.server.on("appointments", "update", { error: { message: "x" } });
  assert.deepEqual(await S.setAutoFaltaReason("a1", fd({ reason: "viagem" })), { success: false, error: "Não foi possível registrar o motivo. Tente de novo." });
});

test("undoAutoFalta: só desfaz falta automática ainda sem check-out e limpa os campos", async () => {
  assert.deepEqual(await S.undoAutoFalta("a1"), { success: false, error: "Sessão não encontrada." });
  env.server.on("appointments", "select", { data: { id: "a1", status: "falta_familia", auto_marked: false, checkout_at: null } });
  assert.deepEqual(await S.undoAutoFalta("a1"), { success: false, error: "Essa sessão não é uma falta automática." });
  env.server.on("appointments", "select", { data: { id: "a1", status: "falta_familia", auto_marked: true, checkout_at: "x" } });
  assert.deepEqual(await S.undoAutoFalta("a1"), { success: false, error: "Sessão já foi encerrada." });
  assert.equal(env.server.calls("appointments", "update").length, 0);

  env.server.on("appointments", "select", { data: { id: "a1", status: "falta_familia", auto_marked: true, checkout_at: null } });
  assert.deepEqual(await S.undoAutoFalta("a1"), { success: true });
  assert.deepEqual(env.server.calls("appointments", "update")[0].payload, {
    status: "confirmada",
    cancel_reason: null,
    cancelled_by: null,
    cancelled_at: null,
    auto_marked: false,
  });
  env.server.on("appointments", "update", { error: { message: "x" } });
  assert.deepEqual(await S.undoAutoFalta("a1"), { success: false, error: "Não foi possível desfazer a falta. Tente de novo." });
});

// ───────────────────────── guias ─────────────────────────

test("linkAuthorizationToAppointment: não sobrescreve vínculo existente", async () => {
  assert.deepEqual(await S.linkAuthorizationToAppointment("a1", ""), { success: false, error: "Selecione uma guia." });
  assert.deepEqual(await S.linkAuthorizationToAppointment("a1", "g1"), { success: false, error: "Sessão não encontrada." });
  env.server.on("appointments", "select", { data: { id: "a1", authorization_id: "g0" } });
  assert.deepEqual(await S.linkAuthorizationToAppointment("a1", "g1"), { success: false, error: "Essa sessão já tem guia vinculada." });
  assert.equal(env.server.calls("appointments", "update").length, 0);
  env.server.on("appointments", "select", { data: { id: "a1", authorization_id: null } });
  assert.deepEqual(await S.linkAuthorizationToAppointment("a1", "g1"), { success: true });
  assert.deepEqual(env.server.calls("appointments", "update")[0].payload, { authorization_id: "g1" });
  env.server.on("appointments", "update", { error: { message: "x" } });
  assert.deepEqual(await S.linkAuthorizationToAppointment("a1", "g1"), { success: false, error: "Não foi possível vincular a guia. Tente de novo." });
});

test("getPatientActiveAuthorizations: sem convênio devolve [] sem consultar guias; com convênio filtra ativas e mapeia", async () => {
  assert.deepEqual(await S.getPatientActiveAuthorizations("p1"), []);
  assert.equal(env.server.calls("authorizations").length, 0);

  env.server.on("patient_insurance", "select", { data: [{ id: "pi1" }, { id: "pi2" }] });
  env.server.on("authorizations", "select", {
    data: [
      {
        id: "g1",
        guide_number: "123",
        procedure_code: "fono",
        sessions_used: 2,
        sessions_authorized: 10,
        valid_to: "2026-12-31",
        beneficiary_signed: true,
        professional_stamped: false,
        authorization_document_attached: true,
        last_progress_report_sent_at: null,
      },
    ],
  });
  const r = await S.getPatientActiveAuthorizations("p1");
  assert.deepEqual(r, [
    {
      id: "g1",
      guideNumber: "123",
      procedureCode: "fono",
      sessionsUsed: 2,
      sessionsAuthorized: 10,
      validTo: "2026-12-31",
      beneficiarySigned: true,
      professionalStamped: false,
      authorizationDocumentAttached: true,
      lastProgressReportSentAt: null,
    },
  ]);
  const q = env.server.calls("authorizations", "select")[0];
  assert.deepEqual(filterOf(q, "in"), ["patient_insurance_id", ["pi1", "pi2"]]);
  assert.deepEqual(filterOf(q, "eq"), ["status", "ativa"]);
});

test("updateAuthorizationChecklist: id vazio, nada a atualizar, parcial, marca relatório enviado e erro", async () => {
  assert.deepEqual(await S.updateAuthorizationChecklist("", { beneficiarySigned: true }), { success: false, error: "Guia inválida." });
  assert.deepEqual(await S.updateAuthorizationChecklist("g1", {}), { success: true });
  assert.deepEqual(await S.updateAuthorizationChecklist("g1", { markProgressReportSentNow: false }), { success: true });
  assert.equal(env.server.log.length, 0);

  assert.deepEqual(await S.updateAuthorizationChecklist("g1", { beneficiarySigned: false, professionalStamped: true }), { success: true });
  assert.deepEqual(env.server.calls("authorizations", "update")[0].payload, { beneficiary_signed: false, professional_stamped: true });
  await S.updateAuthorizationChecklist("g1", { authorizationDocumentAttached: true, markProgressReportSentNow: true });
  assert.deepEqual(env.server.calls("authorizations", "update")[1].payload, {
    authorization_document_attached: true,
    last_progress_report_sent_at: NOW_ISO,
  });
  env.server.on("authorizations", "update", { error: { message: "rls" } });
  assert.deepEqual(await S.updateAuthorizationChecklist("g1", { beneficiarySigned: true }), {
    success: false,
    error: "Não foi possível atualizar o checklist. Verifique sua permissão.",
  });
  // não revalida nada (nem em sucesso)
  assert.deepEqual(env.revalidated, []);
});

// ───────────────────────── vagas e reagendamento ─────────────────────────

test("getAvailableSlots: delega com limite 8 e repassa os parâmetros", async () => {
  const r = await S.getAvailableSlots("room1", "ther1", 40, "a1");
  assert.deepEqual(r, [{ startsAt: "x" }]);
  assert.deepEqual(slotArgs[0], { roomId: "room1", therapistId: "ther1", durationMinutes: 40, excludeAppointmentId: "a1", limit: 8 });
});

test("rescheduleAppointmentAction: zera cancelamento e volta para 'agendada'; traduz conflito de sala/terapeuta", async () => {
  assert.deepEqual(await S.rescheduleAppointmentAction("a1", "2026-12-01T12:00:00Z", "2026-12-01T12:40:00Z"), { success: true });
  assert.deepEqual(env.server.calls("appointments", "update")[0].payload, {
    starts_at: "2026-12-01T12:00:00Z",
    ends_at: "2026-12-01T12:40:00Z",
    status: "agendada",
    cancelled_at: null,
    cancel_reason: null,
  });
  assert.deepEqual(env.revalidated, ["/recepcao/agenda", "/recepcao"]);
  env.server.on("appointments", "update", { error: { code: "23P01", message: "x" } });
  assert.deepEqual(await S.rescheduleAppointmentAction("a1", "a", "b"), { success: false, error: "Sala ou terapeuta já tem sessão nesse horário." });
  env.server.on("appointments", "update", { error: { code: "XX", message: "x" } });
  assert.deepEqual(await S.rescheduleAppointmentAction("a1", "a", "b"), { success: false, error: "Não foi possível reagendar a sessão. Tente de novo." });
});

// ───────────────────────── chegadas (QR) ─────────────────────────

/** appointments.select usado por confirmCheckinRequest + checkIn encadeado. */
function chegadaAppts(opts: { chegada?: unknown; basic?: unknown }) {
  return appts({
    extra: (call) => (call.columns === "status, auto_marked" ? { data: opts.chegada } : undefined),
    basic: opts.basic,
    warn: null,
    count: 0,
  });
}

test("confirmCheckinRequest: sem login", async () => {
  resetEnv({ user: null });
  assert.deepEqual(await CH.confirmCheckinRequest("r1", "a1"), { success: false, error: "Sessão expirada. Faça login novamente." });
});

test("confirmCheckinRequest: chegada inexistente ou já resolvida; sessão inexistente", async () => {
  assert.deepEqual(await CH.confirmCheckinRequest("r1", "a1"), { success: false, error: "Essa chegada já foi resolvida." });
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "confirmado" } });
  assert.deepEqual(await CH.confirmCheckinRequest("r1", "a1"), { success: false, error: "Essa chegada já foi resolvida." });
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  assert.deepEqual(await CH.confirmCheckinRequest("r1", "a1"), { success: false, error: "Sessão não encontrada." });
  assert.equal(env.server.calls("checkin_requests", "update").length, 0);
});

test("confirmCheckinRequest: feliz faz check-in e marca a chegada como confirmada com guarda de status", async () => {
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  env.server.on("appointments", "select", chegadaAppts({ chegada: { status: "agendada", auto_marked: false }, basic: { id: "a1", status: "agendada", checkin_at: null } }));
  const r = await CH.confirmCheckinRequest("r1", "a1");
  assert.ok(r.success);
  assert.equal(env.server.calls("appointments", "update").length, 1);
  const cu = env.server.calls("checkin_requests", "update");
  assert.deepEqual(cu[0].payload, { status: "confirmado", appointment_id: "a1", resolved_at: NOW_ISO, resolved_by: "user-1" });
  assert.deepEqual(cu[0].filters.map((f) => f.args), [["id", "r1"], ["status", "aguardando"]]);
  // ordem: check-in da sessão antes de marcar a chegada
  const iAppt = env.server.log.findIndex((c) => c.table === "appointments" && c.op === "update");
  const iReq = env.server.log.findIndex((c) => c.table === "checkin_requests" && c.op === "update");
  assert.ok(iAppt < iReq);
  assert.ok(env.revalidated.includes("/recepcao/chegadas"));
  assert.ok(env.revalidated.includes("/recepcao"));
});

test("confirmCheckinRequest: falta automática é desfeita antes do check-in", async () => {
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  env.server.on(
    "appointments",
    "select",
    appts({
      extra: (call) => {
        if (call.columns === "status, auto_marked") return { data: { status: "falta_familia", auto_marked: true } };
        if (call.columns === "id, status, auto_marked, checkout_at") return { data: { id: "a1", status: "falta_familia", auto_marked: true, checkout_at: null } };
        return undefined;
      },
      basic: { id: "a1", status: "confirmada", checkin_at: null },
      warn: null,
    }),
  );
  const r = await CH.confirmCheckinRequest("r1", "a1");
  assert.ok(r.success);
  const updates = env.server.calls("appointments", "update");
  assert.equal(updates.length, 2);
  assert.equal((updates[0].payload as { status: string }).status, "confirmada");
  assert.ok("checkin_at" in (updates[1].payload as object));
});

test("confirmCheckinRequest: falha ao desfazer a falta devolve o erro dela e não faz check-in", async () => {
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  env.server.on(
    "appointments",
    "select",
    appts({
      extra: (call) => {
        if (call.columns === "status, auto_marked") return { data: { status: "falta_familia", auto_marked: true } };
        if (call.columns === "id, status, auto_marked, checkout_at") return { data: { id: "a1", status: "falta_familia", auto_marked: true, checkout_at: "x" } };
        return undefined;
      },
    }),
  );
  const r = await CH.confirmCheckinRequest("r1", "a1");
  assert.deepEqual(r, { success: false, error: "Sessão já foi encerrada." });
  assert.equal(env.server.calls("checkin_requests", "update").length, 0);
});

test("confirmCheckinRequest: falta feita à mão (auto_marked=false) NÃO é desfeita; check-in recusa e a chegada fica aguardando", async () => {
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  env.server.on(
    "appointments",
    "select",
    appts({
      extra: (call) => (call.columns === "status, auto_marked" ? { data: { status: "falta_familia", auto_marked: false } } : undefined),
      basic: { id: "a1", status: "falta_familia", checkin_at: null },
    }),
  );
  const r = await CH.confirmCheckinRequest("r1", "a1");
  assert.deepEqual(r, { success: false, error: "Só é possível fazer check-in de sessão agendada ou confirmada." });
  assert.equal(env.server.calls("checkin_requests", "update").length, 0);
});

test("confirmCheckinRequest: se marcar a chegada falhar, o check-in já feito vale e o usuário vê sucesso", async () => {
  env.server.on("checkin_requests", "select", { data: { id: "r1", status: "aguardando" } });
  env.server.on("checkin_requests", "update", { error: { message: "x" } });
  env.server.on("appointments", "select", chegadaAppts({ chegada: { status: "agendada", auto_marked: false }, basic: { id: "a1", status: "agendada", checkin_at: null } }));
  const r = await CH.confirmCheckinRequest("r1", "a1");
  assert.ok(r.success);
  assert.ok(env.revalidated.includes("/recepcao/chegadas"));
});

test("discardCheckinRequest: grava descarte com nota (ou null) e guarda de status", async () => {
  resetEnv({ user: null });
  assert.deepEqual(await CH.discardCheckinRequest("r1", "x"), { success: false, error: "Sessão expirada. Faça login novamente." });
  resetEnv();
  assert.deepEqual(await CH.discardCheckinRequest("r1", "visitante"), { success: true });
  let u = env.server.calls("checkin_requests", "update")[0];
  assert.deepEqual(u.payload, { status: "descartado", resolved_at: NOW_ISO, resolved_by: "user-1", resolution_note: "visitante" });
  assert.deepEqual(u.filters.map((f) => f.args), [["id", "r1"], ["status", "aguardando"]]);
  await CH.discardCheckinRequest("r1", "");
  u = env.server.calls("checkin_requests", "update")[1];
  assert.equal((u.payload as { resolution_note: unknown }).resolution_note, null);
  assert.deepEqual(env.revalidated.slice(0, 2), ["/recepcao/chegadas", "/recepcao"]);
  env.server.on("checkin_requests", "update", { error: { message: "x" } });
  assert.deepEqual(await CH.discardCheckinRequest("r1", "a"), { success: false, error: "Não foi possível descartar a chegada." });
});
