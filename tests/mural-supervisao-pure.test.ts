// tests/mural-supervisao-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeMuralKpis,
  isBroadcastPublished,
  parseMuralTab,
  sortReceivedFamilyDocuments,
  type FamilyDocumentItem,
} from "../lib/mural-supervisao-pure.ts";

test("parseMuralTab: aceita abas válidas e usa 'postagens' como padrão", () => {
  assert.equal(parseMuralTab("postagens"), "postagens");
  assert.equal(parseMuralTab("enquetes"), "enquetes");
  assert.equal(parseMuralTab("nps"), "nps");
  assert.equal(parseMuralTab("envios"), "envios");
  assert.equal(parseMuralTab(" ENVIOS "), "envios");
  assert.equal(parseMuralTab("invalida"), "postagens");
  assert.equal(parseMuralTab(undefined), "postagens");
  assert.equal(parseMuralTab(null), "postagens");
});

test("isBroadcastPublished: distingue calendário e trilha", () => {
  // Calendário geral
  assert.equal(isBroadcastPublished({ status: "publicada", published_at: "2026-12-10T13:00:00Z", track_position: null }), true);
  assert.equal(isBroadcastPublished({ status: "agendada", published_at: null, track_position: null }), false);
  assert.equal(isBroadcastPublished({ status: "pausada", published_at: null, track_position: null }), false);

  // Trilha de boas-vindas (não muda status para "publicada"; vale published_at)
  assert.equal(isBroadcastPublished({ status: "agendada", published_at: "2026-12-05T13:00:00Z", track_position: 1 }), true);
  assert.equal(isBroadcastPublished({ status: "pausada", published_at: "2026-12-05T13:00:00Z", track_position: 2 }), true);
  assert.equal(isBroadcastPublished({ status: "agendada", published_at: null, track_position: 3 }), false);
  assert.equal(isBroadcastPublished({ status: "pausada", published_at: null, track_position: 4 }), false);
});

test("sortReceivedFamilyDocuments: pendentes primeiro (mais antigos no topo), conferidos depois (mais recentes primeiro)", () => {
  const mk = (id: string, uploadedAt: string, reviewedAt: string | null): FamilyDocumentItem => ({
    id,
    patientId: `p-${id}`,
    patientName: `Paciente ${id}`,
    category: "familia_envio",
    note: null,
    originalName: null,
    mimeType: null,
    uploadedAt,
    reviewedAt,
    reviewedByName: reviewedAt ? "Supervisora" : null,
  });

  const input = [
    mk("rev-old", "2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"),
    mk("pend-new", "2026-12-15T10:00:00Z", null),
    mk("rev-new", "2026-12-10T10:00:00Z", "2026-12-11T10:00:00Z"),
    mk("pend-old", "2026-12-05T10:00:00Z", null),
  ];

  const sorted = sortReceivedFamilyDocuments(input);
  assert.deepEqual(
    sorted.map((d) => d.id),
    ["pend-old", "pend-new", "rev-new", "rev-old"],
  );
  // Não muta o array original
  assert.equal(input[0].id, "rev-old");
});

test("computeMuralKpis: agrega mês atual vs. anterior (horário de Belém) e cobertura de fotos", () => {
  // 2026-12-20 em Belém => mês atual "2026-12", mês anterior "2026-11"
  const now = new Date("2026-12-20T15:00:00Z");

  const kpis = computeMuralKpis({
    broadcasts: [
      { status: "publicada", published_at: "2026-12-01T03:30:00Z", track_position: null }, // 2026-12-01 00:30 Belém (mês atual)
      { status: "agendada", published_at: "2026-12-01T02:30:00Z", track_position: 1 }, // 2026-11-30 23:30 Belém (mês anterior!)
      { status: "publicada", published_at: "2026-11-10T13:00:00Z", track_position: null }, // mês anterior
      { status: "agendada", published_at: null, track_position: null }, // não publicada
      { status: "pausada", published_at: null, track_position: 2 }, // não publicada
    ],
    receivedDocs: [
      { uploadedAt: "2026-12-18T12:00:00Z", reviewedAt: null },
      { uploadedAt: "2026-12-10T12:00:00Z", reviewedAt: "2026-12-11T12:00:00Z" },
      { uploadedAt: "2026-11-20T12:00:00Z", reviewedAt: null },
      { uploadedAt: "2026-10-05T12:00:00Z", reviewedAt: "2026-10-06T12:00:00Z" },
    ],
    sentDocs: [
      { uploadedAt: "2026-12-15T14:00:00Z" },
      { uploadedAt: "2026-12-02T14:00:00Z" },
      { uploadedAt: "2026-12-01T14:00:00Z" },
      { uploadedAt: "2026-11-15T14:00:00Z" },
    ],
    photosCount: 15,
    activePatientsCount: 40,
    now,
  });

  assert.equal(kpis.postsPublishedMonth, 1);
  assert.equal(kpis.postsPublishedPrevMonth, 2);
  assert.equal(kpis.postsUnpublishedCount, 2);
  assert.equal(kpis.docsReceivedMonth, 2);
  assert.equal(kpis.docsReceivedPrevMonth, 1);
  assert.equal(kpis.docsPendingReviewCount, 2);
  assert.equal(kpis.docsSentMonth, 3);
  assert.equal(kpis.docsSentPrevMonth, 1);
  assert.equal(kpis.photosCount, 15);
  assert.equal(kpis.activePatientsCount, 40);
  assert.equal(kpis.photoCoveragePct, 38);
});

test("computeMuralKpis: virada de ano (janeiro compara com dezembro do ano anterior) e 0 pacientes ativos", () => {
  const now = new Date("2027-01-10T15:00:00Z");
  const kpis = computeMuralKpis({
    broadcasts: [
      { status: "publicada", published_at: "2027-01-05T13:00:00Z", track_position: null },
      { status: "publicada", published_at: "2026-12-28T13:00:00Z", track_position: null },
    ],
    receivedDocs: [],
    sentDocs: [],
    photosCount: 0,
    activePatientsCount: 0,
    now,
  });

  assert.equal(kpis.postsPublishedMonth, 1);
  assert.equal(kpis.postsPublishedPrevMonth, 1);
  assert.equal(kpis.photoCoveragePct, 0);
});
