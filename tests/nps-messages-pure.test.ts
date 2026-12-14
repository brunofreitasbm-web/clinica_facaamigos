import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildNpsMessages,
  countNpsMessagesByStar,
  filterNpsMessagesByStar,
  score10ToStars,
} from "@/app/gestor/nps/nps-messages-pure";

describe("nps-messages-pure", () => {
  it("capta mensagens de qualquer estrela (1 a 5), NPS mensal (0-10) e Portal Avalie", () => {
    const items = buildNpsMessages(
      [
        {
          id: "s1",
          score: 5,
          trigger_type: "evaluation",
          feedback_text: "Atendimento excelente da equipe!",
          responded_at: "2026-12-10T14:00:00Z",
          alert_status: "ok",
          patients: { full_name: "Ana Clara" },
          guardians: { full_name: "Maria Clara" },
        },
        {
          id: "s2",
          score: 4,
          trigger_type: "devolutiva",
          feedback_text: "Gostei muito, apenas atrasou 5 minutos.",
          responded_at: "2026-12-11T10:00:00Z",
          alert_status: "ok",
          patients: { full_name: "Lucas Silva" },
          guardians: { full_name: "João Silva" },
        },
        {
          id: "s3",
          score: 1,
          trigger_type: "evaluation",
          feedback_text: "Sala estava sem ar condicionado.",
          responded_at: "2026-12-09T09:00:00Z",
          alert_status: "pending_contact",
          patients: { full_name: "Pedro Souza" },
          guardians: { full_name: "Carla Souza" },
        },
        {
          id: "s4",
          score: 10,
          trigger_type: "mensal",
          feedback_text: "Recomendo de olhos fechados.",
          responded_at: "2026-12-12T08:00:00Z",
          alert_status: "ok",
          patients: { full_name: "Sofia Lima" },
          guardians: { full_name: "Rafael Lima" },
        },
        {
          id: "s5-empty",
          score: 5,
          trigger_type: "evaluation",
          feedback_text: "   ",
          responded_at: "2026-12-12T09:00:00Z",
          alert_status: "ok",
        },
        {
          id: "s6-unresponded",
          score: null,
          trigger_type: "evaluation",
          feedback_text: "Texto sem resposta",
          responded_at: null,
          alert_status: "ok",
        },
      ],
      [
        {
          id: "f1",
          category_ratings: { recepcao: "otimo", terapeuta: "bom" },
          comments: "Recepção muito acolhedora.",
          created_at: "2026-12-11T18:00:00Z",
          patients: { full_name: "Enzo Dias" },
          guardians: { full_name: "Paula Dias" },
        },
        {
          id: "f2-no-comment",
          category_ratings: { recepcao: "ruim" },
          comments: null,
          created_at: "2026-12-11T19:00:00Z",
        },
      ],
    );

    assert.equal(items.length, 5);
    assert.deepEqual(
      items.map((i) => i.id),
      ["nps:s4", "feedback:f1", "nps:s2", "nps:s1", "nps:s3"],
    );

    const mensal = items[0];
    assert.equal(mensal.stars, 5);
    assert.equal(mensal.rawScore, 10);
    assert.equal(mensal.scale, "0-10");
    assert.equal(mensal.sourceLabel, "NPS Mensal");

    const portal = items[1];
    assert.equal(portal.source, "portal_avalie");
    assert.equal(portal.stars, 4);

    const fourStar = items[2];
    assert.equal(fourStar.stars, 4);
    assert.equal(fourStar.sourceLabel, "Devolutiva");

    const fiveStar = items[3];
    assert.equal(fiveStar.stars, 5);
    assert.equal(fiveStar.alertStatus, "ok");

    const oneStar = items[4];
    assert.equal(oneStar.stars, 1);
    assert.equal(oneStar.alertStatus, "pending_contact");
  });

  it("filtra e conta corretamente por estrela", () => {
    const items = buildNpsMessages(
      [
        { id: "1", score: 5, trigger_type: "evaluation", feedback_text: "Ótimo", responded_at: "2026-12-10T10:00:00Z" },
        { id: "2", score: 3, trigger_type: "evaluation", feedback_text: "Regular", responded_at: "2026-12-10T11:00:00Z" },
        { id: "3", score: 2, trigger_type: "evaluation", feedback_text: "Ruim", responded_at: "2026-12-10T12:00:00Z" },
        { id: "4", score: 5, trigger_type: "devolutiva", feedback_text: "Perfeito", responded_at: "2026-12-10T13:00:00Z" },
      ],
      [],
    );

    const counts = countNpsMessagesByStar(items);
    assert.deepEqual(counts, { 1: 0, 2: 1, 3: 1, 4: 0, 5: 2 });

    assert.equal(filterNpsMessagesByStar(items, "all").length, 4);
    assert.equal(filterNpsMessagesByStar(items, 5).length, 2);
    assert.equal(filterNpsMessagesByStar(items, 3).length, 1);
    assert.equal(filterNpsMessagesByStar(items, 1).length, 0);
  });

  it("converte notas 0-10 para faixa 1-5 estrelas", () => {
    assert.equal(score10ToStars(0), 1);
    assert.equal(score10ToStars(3), 2);
    assert.equal(score10ToStars(5), 3);
    assert.equal(score10ToStars(8), 4);
    assert.equal(score10ToStars(10), 5);
  });
});
