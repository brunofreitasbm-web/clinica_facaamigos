import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pickVisibleSurveyPrompt } from "../lib/nps-priority-pure.ts";

describe("pickVisibleSurveyPrompt", () => {
  it("prioritizes pending NPS survey over quarterly survey to avoid stacked prompts", () => {
    assert.equal(pickVisibleSurveyPrompt({ hasPendingNps: true, hasPendingQuarterly: true }), "nps");
  });

  it("returns nps when only pending NPS exists", () => {
    assert.equal(pickVisibleSurveyPrompt({ hasPendingNps: true, hasPendingQuarterly: false }), "nps");
  });

  it("returns quarterly when no pending NPS exists", () => {
    assert.equal(pickVisibleSurveyPrompt({ hasPendingNps: false, hasPendingQuarterly: true }), "quarterly");
  });

  it("returns null when neither prompt is pending", () => {
    assert.equal(pickVisibleSurveyPrompt({ hasPendingNps: false, hasPendingQuarterly: false }), null);
  });
});
