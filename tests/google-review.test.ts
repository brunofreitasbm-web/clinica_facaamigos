import { test } from "node:test";
import assert from "node:assert/strict";
import { GOOGLE_REVIEW_URL } from "../lib/google-review.ts";
import { SUGGESTED_TRACK } from "../lib/mural-trilha.ts";
import { linkify } from "../lib/linkify-pure.ts";

test("link do Google no post da trilha é o mesmo do convite fixo (o clique nele também conta)", () => {
  const hrefs = SUGGESTED_TRACK.flatMap((p) => linkify(p.body)).flatMap((p) => (p.kind === "link" && p.href.includes("g.page") ? [p.href] : []));
  assert.deepEqual(hrefs, [GOOGLE_REVIEW_URL]);
});
