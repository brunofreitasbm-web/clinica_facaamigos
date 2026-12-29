// Bloco do prompt com a saudação do horário e o tratamento do responsável (ver
// lib/bot-persona-pure.ts). Uma única consulta, só com as colunas necessárias, no mesmo molde de
// resolvePatientFromPhone (lib/twilio.ts). Nunca lança: sem dado o bot responde sem tratamento.

import { createAdminClient } from "@/lib/supabase/admin";
import { buildAddressBlock } from "@/lib/bot-persona-pure";
import { lastPhoneDigits8, normalizeBrLocalPhone } from "@/lib/phone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

type GuardianRow = { id: string; full_name: string | null; phone: string | null };

const CLINIC_TZ = "America/Sao_Paulo";

function clinicHour(now: Date): number {
  const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TZ, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number.parseInt(hour, 10);
}

export async function loadGuardianAddressBlock(guardianId: string | null, phone: string | null): Promise<string> {
  const hour = clinicHour(new Date());
  let firstName: string | null = null;

  const last8 = phone ? lastPhoneDigits8(phone) : "";
  if (guardianId && phone && last8.length === 8) {
    try {
      const admin = createAdminClient() as Loose;
      const { data, error } = await admin.from("guardians").select("id, full_name, phone").ilike("phone", `%${last8}`);
      if (error) throw error;
      const normalized = normalizeBrLocalPhone(phone);
      const me = ((data ?? []) as GuardianRow[]).find((g) => g.id === guardianId && g.phone && normalizeBrLocalPhone(g.phone) === normalized);
      if (me) {
        firstName = (me.full_name ?? "").trim().split(/\s+/)[0] || null;
      }
    } catch (err) {
      console.error("[Guardian Address] falha ao carregar:", err);
      firstName = null;
    }
  }

  return buildAddressBlock({ firstName, hour });
}
