import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEVOLUTIVA_MIN_LEAD_DAYS,
  DEVOLUTIVA_OFFER_PAGE_SIZE,
  devolutivaMinOfferDate,
  pickDistinctDayOfferPage,
  type OfferCandidate,
  type ShiftOccupancy,
} from "../lib/evaluation-offer-slots-pure.ts";
import { parseSlotReply } from "../lib/evaluation-offer-reply-pure.ts";
import { getEvaluationCalendarCardStyle } from "../lib/evaluation-calendar-card-pure.ts";

function cand(date: string, startMin: number, therapistId = "t1", roomId = "r1"): OfferCandidate {
  const hh = String(Math.floor(startMin / 60)).padStart(2, "0");
  const mm = String(startMin % 60).padStart(2, "0");
  return {
    date,
    startMin,
    endMin: startMin + 50,
    therapistId,
    roomId,
    startsAtIso: `${date}T${hh}:${mm}:00.000Z`,
    endsAtIso: `${date}T${hh}:${mm}:00.000Z`,
  };
}

describe("devolutiva offer slots (D+3, 2 opções)", () => {
  it("calcula data mínima D+3 a partir do OK (hoje + 3 dias)", () => {
    assert.equal(DEVOLUTIVA_MIN_LEAD_DAYS, 3);
    assert.equal(DEVOLUTIVA_OFFER_PAGE_SIZE, 2);
    assert.equal(devolutivaMinOfferDate("2026-12-14"), "2026-12-17");
    assert.equal(devolutivaMinOfferDate("2026-12-28"), "2026-12-31");
  });

  it("prioriza 2 datas distintas na página 0 e avança para os dias seguintes na página 1", () => {
    const occ: ShiftOccupancy = new Map();
    const candidates = [
      cand("2026-12-21", 8 * 60, "t1"),
      cand("2026-12-21", 8 * 60 + 50, "t1"),
      cand("2026-12-22", 9 * 60, "t2"),
      cand("2026-12-23", 10 * 60, "t1"),
      cand("2026-12-24", 14 * 60, "t2"),
    ];

    const page0 = pickDistinctDayOfferPage(candidates, occ, 0, 2);
    assert.equal(page0.length, 2);
    assert.deepEqual(
      page0.map((c) => c.date),
      ["2026-12-21", "2026-12-22"],
    );

    const page1 = pickDistinctDayOfferPage(candidates, occ, 1, 2);
    assert.equal(page1.length, 2);
    assert.deepEqual(
      page1.map((c) => c.date),
      ["2026-12-23", "2026-12-24"],
    );
  });

  it("aceita 2 opções no mesmo dia quando só existe 1 data livre", () => {
    const occ: ShiftOccupancy = new Map();
    const candidates = [cand("2026-12-21", 8 * 60), cand("2026-12-21", 14 * 60)];
    const page0 = pickDistinctDayOfferPage(candidates, occ, 0, 2);
    assert.equal(page0.length, 2);
    assert.deepEqual(
      page0.map((c) => c.startMin),
      [8 * 60, 14 * 60],
    );
  });
});

describe("parseSlotReply com 2 opções de devolutiva", () => {
  const twoSlots = [
    { index: 1, label: "Seg 21/12 às 08:00" },
    { index: 2, label: "Ter 22/12 às 09:00" },
  ];

  it("mapeia 1 e 2 para os slots, 3 para nenhum serve e 4 para atendente", () => {
    assert.deepEqual(parseSlotReply({ body: "1" }, twoSlots), { kind: "slot", index: 1 });
    assert.deepEqual(parseSlotReply({ body: "2" }, twoSlots), { kind: "slot", index: 2 });
    assert.deepEqual(parseSlotReply({ body: "3" }, twoSlots), { kind: "none" });
    assert.deepEqual(parseSlotReply({ body: "4" }, twoSlots), { kind: "human" });
  });
});

describe("diferenciação visual na Agenda", () => {
  it("pinta Anamnese e Devolutiva com cores distintas", () => {
    const anamnese = getEvaluationCalendarCardStyle({ origin: "whatsapp_anamnese", status: "confirmada", isProvisional: false });
    const devolutiva = getEvaluationCalendarCardStyle({ origin: "patient_feedback", status: "confirmada", isProvisional: true });

    assert.equal(anamnese.isDevolutiva, false);
    assert.equal(devolutiva.isDevolutiva, true);
    assert.notEqual(anamnese.background, devolutiva.background);
    assert.notEqual(anamnese.borderColor, devolutiva.borderColor);
    assert.equal(devolutiva.badgeText, "Devolutiva");
  });

  it("destaca devolutiva pendente escolhida no WhatsApp com badge específica", () => {
    const pendingDev = getEvaluationCalendarCardStyle({
      origin: "patient_feedback",
      status: "agendada",
      isProvisional: true,
      confirmedAt: null,
      checkinAt: null,
    });
    assert.equal(pendingDev.isPending, true);
    assert.equal(pendingDev.isDevolutiva, true);
    assert.equal(pendingDev.badgeText, "⚡ DEVOLUTIVA");
  });

  it("sessão comum tem estilo próprio e nunca aparece como pendente de confirmação", () => {
    const sessao = getEvaluationCalendarCardStyle({ origin: "sessao", status: "agendada", isProvisional: true });
    assert.equal(sessao.isPending, false);
    assert.equal(sessao.kindLabel, "Sessão");
    assert.equal(sessao.badgeText, null);
  });
});
