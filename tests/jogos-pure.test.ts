import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ageInYears,
  buildGameSeries,
  chartCoords,
  initialsOf,
  isValidIsoDate,
  matchCandidatos,
  normalizeCpf,
  parseLookupBody,
  parseRegistroBody,
} from "../lib/jogos/pure.ts";
import { allowAttempt, resetAttemptsForTests, verifyJogosSignature } from "../lib/jogos/auth.ts";
import { signBridgeBody } from "../lib/playground/bridge-auth.ts";
import { PUBLIC_PREFIXES } from "../lib/public-paths.ts";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

test("normalizeCpf tira máscara e exige 11 dígitos", () => {
  assert.equal(normalizeCpf("123.456.789-01"), "12345678901");
  assert.equal(normalizeCpf("12345678901"), "12345678901");
  assert.equal(normalizeCpf("1234567890"), null);
  assert.equal(normalizeCpf("123456789012"), null);
  assert.equal(normalizeCpf(null), null);
  assert.equal(normalizeCpf(12345678901), null);
});

test("isValidIsoDate rejeita datas inexistentes", () => {
  assert.ok(isValidIsoDate("2019-05-01"));
  assert.ok(!isValidIsoDate("2019-02-31"));
  assert.ok(!isValidIsoDate("01/05/2019"));
  assert.ok(!isValidIsoDate(20190501));
});

test("parseLookupBody", () => {
  const ok = parseLookupBody({ cpfResponsavel: "123.456.789-01", nascimento: "2019-05-01" });
  assert.deepEqual(ok, { ok: true, value: { cpf: "12345678901", nascimento: "2019-05-01" } });
  assert.equal(parseLookupBody({ cpfResponsavel: "123", nascimento: "2019-05-01" }).ok, false);
  assert.equal(parseLookupBody({ cpfResponsavel: "12345678901", nascimento: "x" }).ok, false);
  assert.equal(parseLookupBody(null).ok, false);
  assert.equal(parseLookupBody([]).ok, false);
});

const registro = {
  participanteId: UUID_A,
  jogo: "vigia-do-farol",
  jogoNome: "Vigia do Farol",
  nivel: 0,
  pontos: 30,
  duracaoS: 60,
  jogadas: 12,
  jogadoEm: "2026-12-03T19:00:00.000Z",
  aplicadoPorNome: "  Ana  ",
  origem: "clinica",
  idempotencia: UUID_B,
};

test("parseRegistroBody aceita o exemplo do contrato", () => {
  const r = parseRegistroBody(registro);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.aplicadoPorNome, "Ana");
    assert.equal(r.value.jogadoEm, "2026-12-03T19:00:00.000Z");
    assert.equal(r.value.nivel, 0);
  }
});

test("parseRegistroBody aceita opcionais ausentes", () => {
  const { nivel, duracaoS, jogadas, aplicadoPorNome, origem, ...min } = registro;
  void nivel; void duracaoS; void jogadas; void aplicadoPorNome; void origem;
  const r = parseRegistroBody(min);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([r.value.nivel, r.value.duracaoS, r.value.jogadas, r.value.aplicadoPorNome], [null, null, null, null]);
});

test("parseRegistroBody rejeita valores fora de faixa", () => {
  const bad = (patch: object) => parseRegistroBody({ ...registro, ...patch }).ok;
  assert.equal(bad({ pontos: -1 }), false);
  assert.equal(bad({ pontos: 100001 }), false);
  assert.equal(bad({ pontos: 1.5 }), false);
  assert.equal(bad({ pontos: "30" }), false);
  assert.equal(bad({ nivel: 3 }), false);
  assert.equal(bad({ nivel: -1 }), false);
  assert.equal(bad({ jogadas: 0 }), false);
  assert.equal(bad({ duracaoS: 14401 }), false);
  assert.equal(bad({ duracaoS: -1 }), false);
  assert.equal(bad({ participanteId: "abc" }), false);
  assert.equal(bad({ idempotencia: "abc" }), false);
  assert.equal(bad({ jogadoEm: "ontem" }), false);
  assert.equal(bad({ jogo: "" }), false);
  assert.equal(bad({ pontos: 0, duracaoS: 0, nivel: 2, jogadas: 1 }), true);
  assert.equal(bad({ pontos: 100000, duracaoS: 14400 }), true);
});

test("initialsOf e ageInYears", () => {
  assert.equal(initialsOf("Lucas Souza Lima"), "L.L.");
  assert.equal(initialsOf("  maria "), "M.");
  assert.equal(initialsOf("Álvaro de Souza"), "Á.S.");
  assert.equal(initialsOf(""), "?");
  const now = new Date("2026-12-03T12:00:00Z");
  assert.equal(ageInYears("2019-05-01", now), 7);
  assert.equal(ageInYears("2019-12-04", now), 6);
  assert.equal(ageInYears("2019-12-03", now), 7);
});

test("matchCandidatos compara CPF sem máscara, do responsável ou do próprio", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const patients = [
    { id: "p1", full_name: "Lucas Souza", birth_date: "2019-05-01", cpf: null },
    { id: "p2", full_name: "Bia Costa", birth_date: "2019-05-01", cpf: "987.654.321-00" },
    { id: "p3", full_name: "Caio Dias", birth_date: "2019-05-01", cpf: null },
  ];
  const guardians = [
    { patient_id: "p1", cpf: "123.456.789-01" }, // máscara antiga
    { patient_id: "p3", cpf: "00000000000" },
    { patient_id: "p3", cpf: null },
  ];
  assert.deepEqual(matchCandidatos("12345678901", patients, guardians, now), [{ id: "p1", iniciais: "L.S.", idade: 7 }]);
  assert.deepEqual(matchCandidatos("98765432100", patients, guardians, now), [{ id: "p2", iniciais: "B.C.", idade: 7 }]);
  assert.deepEqual(matchCandidatos("11111111111", patients, guardians, now), []);
  const keys = Object.keys(matchCandidatos("12345678901", patients, guardians, now)[0]!).sort();
  assert.deepEqual(keys, ["id", "idade", "iniciais"]);
});

test("buildGameSeries agrupa por jogo, em ordem cronológica", () => {
  const rec = (id: string, game: string, name: string, at: string, score: number) => ({
    id, game_key: game, game_name_snapshot: name, level: 0, played_at: at, score, duration_s: 60, plays: 1,
  });
  const series = buildGameSeries([
    rec("1", "a", "Jogo A", "2026-12-03T10:00:00Z", 50),
    rec("2", "b", "Jogo B", "2026-12-01T10:00:00Z", 10),
    rec("3", "a", "Jogo A", "2026-12-01T10:00:00Z", 20),
  ]);
  assert.equal(series.length, 2);
  assert.equal(series[0]!.gameKey, "a"); // jogado mais recentemente primeiro
  assert.deepEqual(series[0]!.points.map((p) => p.score), [20, 50]);
  assert.equal(series[0]!.best, 50);
  assert.equal(series[0]!.total, 2);
  assert.deepEqual(buildGameSeries([]), []);
});

test("chartCoords: 1 ponto fica no centro; maior valor no topo", () => {
  assert.deepEqual(chartCoords([], 100, 50), []);
  const one = chartCoords([{ score: 5 }], 100, 50);
  assert.equal(one[0]!.x, 50);
  const two = chartCoords([{ score: 0 }, { score: 10 }], 100, 50, 8);
  assert.equal(two[0]!.y, 42);
  assert.equal(two[1]!.y, 8);
  assert.equal(two[1]!.x, 92);
});

test("verifyJogosSignature: HMAC com timestamp em ms e janela de 300 s", () => {
  const secret = "segredo-de-teste";
  const body = JSON.stringify({ a: 1 });
  const now = 1_800_000_000_000;
  const sig = signBridgeBody(secret, now, body);
  const base = { secret, rawBody: body, nowMs: now };
  assert.deepEqual(verifyJogosSignature({ ...base, timestampHeader: String(now), signatureHeader: sig }), { ok: true });
  assert.deepEqual(verifyJogosSignature({ ...base, timestampHeader: String(now - 299_000), signatureHeader: signBridgeBody(secret, now - 299_000, body) }), { ok: true });
  assert.equal(verifyJogosSignature({ ...base, timestampHeader: String(now - 301_000), signatureHeader: signBridgeBody(secret, now - 301_000, body) }).ok, false);
  assert.equal(verifyJogosSignature({ ...base, timestampHeader: String(now), signatureHeader: sig, rawBody: body + " " }).ok, false);
  assert.equal(verifyJogosSignature({ ...base, secret: undefined, timestampHeader: String(now), signatureHeader: sig }).ok, false);
  assert.equal(verifyJogosSignature({ ...base, timestampHeader: null, signatureHeader: sig }).ok, false);
  assert.equal(verifyJogosSignature({ ...base, timestampHeader: String(now), signatureHeader: "zz" }).ok, false);
  assert.equal(verifyJogosSignature({ ...base, timestampHeader: "1e12", signatureHeader: sig }).ok, false);
});

beforeEach(() => resetAttemptsForTests());

test("allowAttempt limita por janela de 1 minuto", () => {
  for (let i = 0; i < 30; i++) assert.ok(allowAttempt("k", 30, 1000));
  assert.equal(allowAttempt("k", 30, 2000), false);
  assert.ok(allowAttempt("outro", 30, 2000));
  assert.ok(allowAttempt("k", 30, 61_001));
});

test("/api/jogos é público no middleware e as rotas autenticam antes de abrir o banco", () => {
  assert.ok(PUBLIC_PREFIXES.includes("/api/jogos"));
  for (const dir of ["lookup", "registro"]) {
    const src = readFileSync(`app/api/jogos/${dir}/route.ts`, "utf8");
    assert.match(src, /readJogosRequest\(/);
    assert.ok(src.indexOf("readJogosRequest(") < src.indexOf("createAdminClient()"), dir);
    assert.doesNotMatch(src, /console\.(log|error|warn)\([^)]*(cpf|body)/i, `${dir} não pode logar CPF/corpo`);
  }
});
