import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FAMILY_ENGAGEMENT_LABEL,
  FAMILY_MOOD_LABEL,
  suggestFamilyEngagement,
  validateFamilySummaryInput,
} from "../lib/family-session-summary-pure.ts";

describe("family-session-summary-pure", () => {
  it("maps clinical presence 1-5 to friendly family engagement", () => {
    assert.equal(suggestFamilyEngagement(5), "alto");
    assert.equal(suggestFamilyEngagement(4), "alto");
    assert.equal(suggestFamilyEngagement(3), "moderado");
    assert.equal(suggestFamilyEngagement(2), "sensivel");
    assert.equal(suggestFamilyEngagement(1), "sensivel");
    assert.equal(suggestFamilyEngagement(null), "moderado");
  });

  it("validates mood, engagement and highlight length", () => {
    const ok = validateFamilySummaryInput({
      mood: "alegre",
      engagement: "alto",
      highlight: "Brincou super bem hoje!",
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(FAMILY_MOOD_LABEL[ok.data.mood], "Alegre e tranquilo");
      assert.equal(FAMILY_ENGAGEMENT_LABEL[ok.data.engagement], "Muito participativo");
    }

    assert.equal(validateFamilySummaryInput({ mood: "x", engagement: "alto", highlight: "Bom dia" }).ok, false);
    assert.equal(validateFamilySummaryInput({ mood: "alegre", engagement: "x", highlight: "Bom dia" }).ok, false);
    assert.equal(validateFamilySummaryInput({ mood: "alegre", engagement: "alto", highlight: "oi" }).ok, false);
    assert.equal(
      validateFamilySummaryInput({ mood: "alegre", engagement: "alto", highlight: "a".repeat(241) }).ok,
      false,
    );
  });
});
