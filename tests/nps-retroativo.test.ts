import { test } from "node:test";
import assert from "node:assert/strict";
import {
  selectNpsRetroEligible,
  maskPhone,
  isSendWindowOpen,
  type RetroPatient,
  type RetroGuardian,
  type RetroOrigin,
  type RetroSurvey,
} from "../lib/nps-retroativo-pure.ts";
import {
  parseNpsScore,
  looksLikeScoreAttempt,
  npsStepOf,
  isSkipComment,
  isCommentWindowOpen,
  averageScore,
  isDetractor,
  npsFinalMessage,
  npsCommentRequest,
} from "../lib/nps-reply-pure.ts";

const P = (id: string, status = "ativo"): RetroPatient => ({ id, full_name: `Crianca ${id}`, status });
const G = (id: string, patient_id: string, phone: string | null, fin = false): RetroGuardian => ({
  id,
  patient_id,
  full_name: `Resp ${id}`,
  phone,
  is_financial: fin,
});

test("seleção: um item por paciente, avaliação + anamnese viram um só", () => {
  const origins: RetroOrigin[] = [
    { patient_id: "a", at: "2026-01-01", kind: "avaliacao", appointment_id: "ap1" },
    { patient_id: "a", at: "2026-02-01", kind: "anamnese" },
  ];
  const r = selectNpsRetroEligible({
    patients: [P("a")],
    guardians: [G("g1", "a", "21999990000")],
    origins,
    surveys: [],
  });
  assert.equal(r.eligible.length, 1);
  assert.equal(r.eligible[0].origin, "anamnese");
  assert.equal(r.eligible[0].appointmentId, "ap1");
  assert.equal(r.eligible[0].tipo, "nunca");
});

test("seleção: prefere responsável financeiro com telefone", () => {
  const r = selectNpsRetroEligible({
    patients: [P("a")],
    guardians: [G("g1", "a", "21999990001"), G("g2", "a", "21999990002", true)],
    origins: [{ patient_id: "a", at: "2026-01-01", kind: "avaliacao" }],
    surveys: [],
  });
  assert.equal(r.eligible[0].guardianId, "g2");
});

test("seleção: financeiro sem telefone cai para outro responsável com telefone", () => {
  const r = selectNpsRetroEligible({
    patients: [P("a")],
    guardians: [G("g1", "a", "21999990001"), G("g2", "a", null, true)],
    origins: [{ patient_id: "a", at: "2026-01-01", kind: "avaliacao" }],
    surveys: [],
  });
  assert.equal(r.eligible[0].guardianId, "g1");
});

test("seleção: pendente sem resposta vira reenvio; respondida é pulada; sem responsável/telefone pulados", () => {
  const surveys: RetroSurvey[] = [
    { id: "s1", patient_id: "b", responded_at: null },
    { id: "s2", patient_id: "c", responded_at: "2026-03-01" },
  ];
  const o = (id: string): RetroOrigin => ({ patient_id: id, at: "2026-01-01", kind: "avaliacao" });
  const r = selectNpsRetroEligible({
    patients: [P("b"), P("c"), P("d"), P("e", "inativo")],
    guardians: [G("g1", "b", "21999990001"), G("g2", "c", "21999990002"), G("g3", "e", "12")],
    origins: [o("b"), o("c"), o("d"), o("e")],
    surveys,
  });
  assert.deepEqual(r.eligible.map((i) => [i.patientId, i.tipo, i.surveyId]), [["b", "reenvio", "s1"]]);
  const reasons = Object.fromEntries(r.skipped.map((s) => [s.patientId, s.reason]));
  assert.deepEqual(reasons, { c: "ja_respondeu", d: "sem_responsavel", e: "sem_telefone" });
});

test("seleção: 'nunca' vem antes de 'reenvio'", () => {
  const r = selectNpsRetroEligible({
    patients: [P("a"), P("b")],
    guardians: [G("g1", "a", "21999990001"), G("g2", "b", "21999990002")],
    origins: [
      { patient_id: "a", at: "2026-05-01", kind: "avaliacao" },
      { patient_id: "b", at: "2026-01-01", kind: "avaliacao" },
    ],
    surveys: [{ id: "s", patient_id: "a", responded_at: null }],
  });
  assert.deepEqual(r.eligible.map((i) => i.patientId), ["b", "a"]);
});

test("telefone mascarado e janela de envio 8h-20h", () => {
  assert.equal(maskPhone("(21) 99999-1234"), "(••) •••••-1234");
  assert.equal(isSendWindowOpen(new Date("2026-12-14T15:00:00Z")), true); // 12h BRT
  assert.equal(isSendWindowOpen(new Date("2026-12-14T10:00:00Z")), false); // 7h BRT
  assert.equal(isSendWindowOpen(new Date("2026-12-14T23:30:00Z")), false); // 20h30 BRT
});

test("resposta: notas por botão e texto; o resto não é nota", () => {
  assert.equal(parseNpsScore("", "nps_otimo"), 5);
  assert.equal(parseNpsScore("", "nps_bom"), 4);
  assert.equal(parseNpsScore("", "nps_melhorar"), 2);
  assert.equal(parseNpsScore("5"), 5);
  assert.equal(parseNpsScore(" nota 4 "), 4);
  assert.equal(parseNpsScore("6"), null);
  assert.equal(parseNpsScore("0"), null);
  assert.equal(parseNpsScore("oi"), null);
  assert.equal(parseNpsScore("Excelente"), 5);
  assert.equal(parseNpsScore("Ótimo!"), 5);
  assert.equal(parseNpsScore("bom"), 4);
  assert.equal(parseNpsScore("Regular"), 3);
  assert.equal(parseNpsScore("péssimo"), 1);
  assert.equal(parseNpsScore("bom dia"), null);
  assert.equal(parseNpsScore("ótimo, mas queria falar da guia"), null);
  assert.equal(looksLikeScoreAttempt("Sim"), true);
  assert.equal(looksLikeScoreAttempt("quando vence a guia do meu filho?"), false);
  assert.equal(parseNpsScore("quero marcar para as 3"), null);
});

test("resposta: etapas, PULAR, janela de 30 min, média e detrator", () => {
  const base = { scoreEspaco: null, scoreEquipe: null, commentRequestedAt: null, feedbackText: null, respondedAt: null };
  assert.equal(npsStepOf(base), "espaco");
  assert.equal(npsStepOf({ ...base, scoreEspaco: 5 }), "equipe");
  assert.equal(npsStepOf({ ...base, scoreEspaco: 5, scoreEquipe: 4, commentRequestedAt: "x" }), "comentario");
  assert.equal(npsStepOf({ ...base, scoreEspaco: 5, scoreEquipe: 4, commentRequestedAt: "x", feedbackText: "ok" }), "concluida");
  assert.equal(isSkipComment(" pular "), true);
  assert.equal(isSkipComment("pular tudo"), false);
  const t = "2026-12-14T12:00:00Z";
  assert.equal(isCommentWindowOpen(t, Date.parse(t) + 29 * 60000), true);
  assert.equal(isCommentWindowOpen(t, Date.parse(t) + 31 * 60000), false);
  assert.equal(isCommentWindowOpen(null, 0), false);
  assert.equal(averageScore(5, 4), 5);
  assert.equal(averageScore(2, 4), 3);
  assert.equal(isDetractor(5, 3), true);
  assert.equal(isDetractor(4, 4), false);
});

test("mensagem final cita o portal e só o que existe nele", () => {
  const m = npsFinalMessage("https://app.test/");
  assert.match(m, /https:\/\/app\.test\/familia#mural$/);
  assert.match(m, /mural/);
  assert.match(m, /envia documentos/);
  assert.match(m, /supervisão/);
});

test("pedido de comentário leva o link curto do portal", () => {
  assert.match(npsCommentRequest(true, "https://app.test"), /Veja o portal da família: https:\/\/app\.test\/familia#mural$/);
  assert.match(npsCommentRequest(false, "https://app.test"), /PULAR/);
});
