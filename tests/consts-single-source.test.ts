import test from "node:test";
import assert from "node:assert/strict";
import { CLINIC_NAME } from "../lib/clinic-identity.ts";
import { CLINIC_DOCUMENTS_BUCKET, SIGNED_URL_TTL_SECONDS } from "../lib/file-access.ts";
import { isUuid, isUuidFormat } from "../lib/uuid.ts";

// Literais originais (copiados byte a byte dos arquivos antes da troca).
const ORIG_BRAND = "FaçaAmigos - Centro de Terapia Comportamental";
const ORIG_BUCKET = "clinic-documents";
const ORIG_TTL = 900;
const ORIG_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

test("CLINIC_NAME é byte a byte igual ao texto da marca copiado em 8 arquivos", () => {
  assert.equal(CLINIC_NAME, ORIG_BRAND);
  assert.ok(Buffer.from(CLINIC_NAME, "utf8").equals(Buffer.from(ORIG_BRAND, "utf8")));
  // ç em forma composta (U+00E7), hífen ASCII, espaços simples.
  assert.ok(CLINIC_NAME.includes("ç") && CLINIC_NAME.includes(" - "));
});

test("bucket de documentos e TTL de URL assinada iguais aos literais originais", () => {
  assert.equal(CLINIC_DOCUMENTS_BUCKET, ORIG_BUCKET);
  assert.equal(SIGNED_URL_TTL_SECONDS, ORIG_TTL);
});

const UUID_GRID = [
  "",
  " ",
  "abc",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "6F1C2D3E-4A5B-6C7D-8E9F-0A1B2C3D4E5F",
  " 6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f ",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f\n",
  "6f1c2d3e4a5b6c7d8e9f0a1b2c3d4e5f",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f0",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5g",
  "00000000-0000-0000-0000-000000000000",
  "ffffffff-ffff-ffff-ffff-ffffffffffff",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f,6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "/recepcao/pacientes",
  "123456",
  "açúcar",
  "6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/editar",
];

test("isUuid e isUuidFormat iguais ao regex original para toda string da grade", () => {
  for (const s of UUID_GRID) {
    assert.equal(isUuid(s), ORIG_UUID_RE.test(s), JSON.stringify(s));
    assert.equal(isUuidFormat(s), ORIG_UUID_RE.test(s), JSON.stringify(s));
  }
});

test("isUuid composto com trim/lowercase iguala normalizePosUnitId original", () => {
  const orig = (raw: string) => {
    const t = (raw ?? "").trim().toLowerCase();
    return ORIG_UUID_RE.test(t) ? t : null;
  };
  const novo = (raw: string) => {
    const t = (raw ?? "").trim().toLowerCase();
    return isUuid(t) ? t : null;
  };
  for (const s of [...UUID_GRID, undefined as unknown as string, null as unknown as string]) assert.equal(novo(s), orig(s));
});

test("isUuid diverge do regex só para não-string (nenhum chamador troca passa não-string)", () => {
  assert.equal(isUuid(undefined), false);
  assert.equal(isUuid(null), false);
  assert.equal(isUuid(123), false);
});
