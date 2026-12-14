import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePortalChatSubject,
  portalChatSubjectLabel,
  PORTAL_CHAT_SUBJECTS,
} from "../lib/portal-chat-subjects.ts";
import { groupFamilyThreads } from "../lib/family-threads-pure.ts";

describe("portal-chat-subjects", () => {
  it("normalizes known subjects and rejects unknown ones", () => {
    for (const s of PORTAL_CHAT_SUBJECTS) {
      assert.equal(normalizePortalChatSubject(s), s);
      assert.ok(portalChatSubjectLabel(s));
    }
    assert.equal(normalizePortalChatSubject("invalido"), null);
    assert.equal(normalizePortalChatSubject(null), null);
    assert.equal(portalChatSubjectLabel("invalido"), null);
  });

  it("preserves subject, assignedSupervisorId and attachment flag in groupFamilyThreads", () => {
    const threads = groupFamilyThreads([
      {
        patient_id: "p1",
        body: null,
        sent_at: "2026-12-15T12:00:00Z",
        direction: "inbound",
        read_at: null,
        sender_type: "user",
        template_key: null,
        subject: "relatorio",
        assigned_supervisor_id: "sup-1",
        attachment_storage_path: "portal-chat/p1/doc.pdf",
        patients: { full_name: "Ana Clara" },
      },
    ]);
    assert.equal(threads.length, 1);
    assert.equal(threads[0].lastSubject, "relatorio");
    assert.equal(threads[0].assignedSupervisorId, "sup-1");
    assert.equal(threads[0].hasAttachment, true);
    assert.equal(threads[0].lastBody, "[Anexo]");
  });
});
