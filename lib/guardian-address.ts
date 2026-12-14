// Bloco do prompt com a saudação do horário e o tratamento do responsável (ver
// lib/bot-persona-pure.ts). Uma única consulta, só com as colunas necessárias, no mesmo molde de
// resolvePatientFromPhone (lib/twilio.ts). Nunca lança: sem dado o bot responde sem tratamento.
//
// Telefone compartilhado: se os responsáveis que usam o número não têm todos o mesmo vínculo
// (mãe e pai, mãe e "outro"...), não dá para saber quem está digitando; o tratamento por vínculo
// é descartado e o bot chama pelo primeiro nome.

import { createAdminClient } from "@/lib/supabase/admin";
import { buildAddressBlock, normalizeGuardianKind, type GuardianKind } from "@/lib/bot-persona-pure";
import { lastPhoneDigits8, normalizeBrLocalPhone } from "@/lib/phone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

type GuardianRow = { id: string; full_name: string | null; relationship: string | null; phone: string | null };

const CLINIC_TZ = "America/Sao_Paulo";

function clinicHour(now: Date): number {
  const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TZ, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number.parseInt(hour, 10);
}

export async function loadGuardianAddressBlock(guardianId: string | null, phone: string | null): Promise<string> {
  const hour = clinicHour(new Date());
  let kind: GuardianKind | null = null;
  let firstName: string | null = null;

  const last8 = phone ? lastPhoneDigits8(phone) : "";
  if (guardianId && phone && last8.length === 8) {
    try {
      const admin = createAdminClient() as Loose;
      const { data, error } = await admin.from("guardians").select("id, full_name, relationship, phone").ilike("phone", `%${last8}`);
      if (error) throw error;
      const normalized = normalizeBrLocalPhone(phone);
      const sharing = ((data ?? []) as GuardianRow[]).filter((g) => g.phone && normalizeBrLocalPhone(g.phone) === normalized);
      const me = sharing.find((g) => g.id === guardianId);
      if (me) {
        firstName = (me.full_name ?? "").trim().split(/\s+/)[0] || null;
        const kinds = new Set(sharing.map((g) => normalizeGuardianKind(g.relationship)));
        kind = kinds.size === 1 ? [...kinds][0] : null;
      }
    } catch (err) {
      console.error("[Guardian Address] falha ao carregar:", err);
      kind = null;
      firstName = null;
    }
  }

  return buildAddressBlock({ kind, firstName, hour });
}
