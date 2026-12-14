// Bloco do prompt com a saudação do horário e o tratamento do responsável (ver
// lib/bot-persona-pure.ts). Lê só nome e vínculo, por chave primária. Nunca lança: sem dado o
// bot responde sem tratamento.

import { createAdminClient } from "@/lib/supabase/admin";
import { buildAddressBlock, normalizeGuardianKind, type GuardianKind } from "@/lib/bot-persona-pure";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const CLINIC_TZ = "America/Sao_Paulo";

function clinicHour(now: Date): number {
  const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TZ, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number.parseInt(hour, 10);
}

export async function loadGuardianAddressBlock(guardianId: string | null): Promise<string> {
  const hour = clinicHour(new Date());
  let kind: GuardianKind | null = null;
  let firstName: string | null = null;

  if (guardianId) {
    try {
      const admin = createAdminClient() as Loose;
      const { data, error } = await admin.from("guardians").select("full_name, relationship").eq("id", guardianId).maybeSingle();
      if (error) throw error;
      if (data) {
        kind = normalizeGuardianKind(data.relationship as string | null);
        firstName = ((data.full_name as string | null) ?? "").trim().split(/\s+/)[0] || null;
      }
    } catch (err) {
      console.error("[Guardian Address] falha ao carregar:", err);
      kind = null;
      firstName = null;
    }
  }

  return buildAddressBlock({ kind, firstName, hour });
}
