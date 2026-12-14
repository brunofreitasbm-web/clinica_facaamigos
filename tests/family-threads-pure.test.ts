import { test } from "node:test";
import assert from "node:assert/strict";
import { groupFamilyThreads, isFamilyChatMessage, type ThreadMessage } from "../lib/family-threads-pure.ts";

const msg = (
  patient_id: string,
  name: string,
  sent_at: string,
  direction: string,
  read_at: string | null = null,
  extra: Partial<Pick<ThreadMessage, "sender_type" | "template_key">> = {},
): ThreadMessage => ({
  patient_id,
  body: `${name} ${sent_at}`,
  sent_at,
  direction,
  read_at,
  sender_type: extra.sender_type ?? (direction === "outbound" ? "agent" : "user"),
  template_key: extra.template_key ?? null,
  patients: { full_name: name },
});

test("agrupa por criança, não respondidas primeiro e conta pendentes", () => {
  const threads = groupFamilyThreads([
    msg("a", "Ana", "2026-01-03T10:00:00Z", "outbound"),
    msg("a", "Ana", "2026-01-02T10:00:00Z", "inbound", "2026-01-03T10:00:00Z"),
    msg("b", "Bia", "2026-01-01T10:00:00Z", "inbound"),
    msg("b", "Bia", "2026-01-01T11:00:00Z", "inbound"),
  ]);
  assert.deepEqual(threads.map((t) => [t.patientId, t.unread]), [["b", 2], ["a", 0]]);
  assert.equal(threads[1].lastBody, "Ana 2026-01-03T10:00:00Z");
});

test("ignora alertas internos, avisos automáticos e mensagens de bot/sistema", () => {
  const threads = groupFamilyThreads([
    msg("a", "Ana", "2026-01-05T10:00:00Z", "inbound", null, { template_key: "pts_missing_alert" }),
    msg("a", "Ana", "2026-01-05T11:00:00Z", "inbound", null, { template_key: "relatorio_solicitado" }),
    msg("a", "Ana", "2026-01-05T12:00:00Z", "inbound", null, { template_key: "pedido_remarcacao" }),
    msg("b", "Bia", "2026-01-05T13:00:00Z", "outbound", null, { sender_type: "system", template_key: "troca_paciente_sessao" }),
    msg("b", "Bia", "2026-01-05T14:00:00Z", "outbound", null, { sender_type: "system", template_key: "aviso_faltas" }),
    msg("c", "Caio", "2026-01-05T15:00:00Z", "outbound", null, { sender_type: "bot" }),
    msg("d", "Duda", "2026-01-04T09:00:00Z", "inbound", null, { sender_type: "user", template_key: null }),
    msg("e", "Eva", "2026-01-04T10:00:00Z", "outbound", null, { sender_type: "agent", template_key: null }),
  ]);

  assert.deepEqual(threads.map((t) => [t.patientId, t.unread]), [["d", 1], ["e", 0]]);
  assert.equal(isFamilyChatMessage({ direction: "inbound", sender_type: "user", template_key: null }), true);
  assert.equal(isFamilyChatMessage({ direction: "outbound", sender_type: "agent", template_key: null }), true);
  assert.equal(isFamilyChatMessage({ direction: "inbound", sender_type: "user", template_key: "pts_missing_alert" }), false);
  assert.equal(isFamilyChatMessage({ direction: "outbound", sender_type: "system", template_key: null }), false);
  assert.equal(isFamilyChatMessage({ direction: "outbound", sender_type: "bot", template_key: null }), false);
});
