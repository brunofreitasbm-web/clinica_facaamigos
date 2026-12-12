import type { DraftAuthorizedGuide } from "./draft-types";

export function parseAuthorizedGuide(raw: unknown): DraftAuthorizedGuide | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const sessions = Number(g.sessions_authorized);
  return {
    guide_number: text(g.guide_number),
    procedure_code: text(g.procedure_code),
    sessions_authorized: Number.isFinite(sessions) && sessions > 0 ? sessions : null,
    valid_from: text(g.valid_from),
    valid_to: text(g.valid_to),
    authorization_password: text(g.authorization_password),
    password_valid_until: text(g.password_valid_until),
    procedures: parseGuideProcedures(g.procedures),
  };
}

export function parseGuideProcedures(raw: unknown): DraftAuthorizedGuide["procedures"] {
  if (!Array.isArray(raw)) return [];
  const out: DraftAuthorizedGuide["procedures"] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const quantity = Number(p.quantity);
    if (typeof p.code !== "string" || !p.code.trim() || !Number.isFinite(quantity) || quantity <= 0) continue;
    out.push({ code: p.code.trim(), description: typeof p.description === "string" ? p.description.trim() : "", quantity });
  }
  return out;
}

export function suggestedGuideFromExtraction(extracted: unknown): DraftAuthorizedGuide | null {
  if (!extracted || typeof extracted !== "object") return null;
  const guide = parseAuthorizedGuide((extracted as Record<string, unknown>).authorization);
  if (!guide) return null;
  return Object.values(guide).some((v) => v !== null) ? guide : null;
}
