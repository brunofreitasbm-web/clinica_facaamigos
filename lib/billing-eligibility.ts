import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { zonedDateTimeToUtc, civilDateInTimeZone } from "@/lib/timezone";
import { nextMonthStartOf } from "@/lib/period";

export type EligibleSession = {
  appointmentId: string;
  patientName: string;
  startsAt: string;
  procedureCode: string;
  /** Total da linha (preço unitário × `quantity`). */
  amount: number;
  /**
   * Quantas sessões da guia esta linha cobra. É 1 em todo atendimento comum;
   * no Treino ABA o bloco de 2h consome 3 sessões somadas das guias ABA e
   * pode virar mais de uma linha — uma por guia que pagou, com a quantidade
   * que pagou (ver `aba_training_consumptions`).
   */
  quantity: number;
};

export type InconsistentSession = {
  appointmentId: string;
  patientName: string;
  startsAt: string;
  reason: string;
};

export type CompetenceEligibility = {
  eligible: EligibleSession[];
  inconsistent: InconsistentSession[];
};

/**
 * Sessões sem evolução, em lote (mesma regra de `session_note_pending`; ver
 * 20260910100000_batch_overdue_session_notes.sql). Blocos de 1000 por causa do
 * teto de linhas da API. Erro lança: seguir sem a resposta marcaria o bloco
 * inteiro como faturável.
 */
export async function pendingNoteIds(
  supabase: SupabaseClient<Database>,
  appointmentIds: string[],
): Promise<Set<string>> {
  const chunks: string[][] = [];
  for (let i = 0; i < appointmentIds.length; i += 1000) chunks.push(appointmentIds.slice(i, i + 1000));

  const results = await Promise.all(
    chunks.map((chunk) => supabase.rpc("session_notes_pending_status", { p_appointment_ids: chunk })),
  );

  const pending = new Set<string>();
  for (const { data, error } of results) {
    if (error) throw new Error(`Não foi possível verificar as evoluções pendentes: ${error.message}`);
    for (const row of data ?? []) if (row.is_pending) pending.add(row.appointment_id);
  }
  return pending;
}

/**
 * Elegibilidade de fechamento de competência (PRD §9.8 / Fase 1 "Fechamento
 * de competência"). Reusada pela Server Action de fechamento
 * (`app/faturamento/competencias/actions.ts`, que insere `billing_items`
 * pras sessões `eligible`) e pela página de detalhe da competência (que
 * exibe `inconsistent` recalculado on-the-fly, sem persistir nada).
 *
 * Critérios de elegibilidade de uma sessão (todos precisam ser verdade):
 * 1. `appointments.status = 'realizada'`
 * 2. `starts_at` dentro do mês de competência, em CLINIC_TIMEZONE
 * 3. paciente com `patient_insurance` vinculado a este convênio (`is_private=false`)
 * 4. existe `session_notes` pro appointment (evolução) — checado via RPC
 *    `session_notes_pending_status`, já que a policy de leitura de `session_notes`
 *    não inclui o papel `faturamento` (só `gestor`/`supervisor`/terapeuta
 *    dono da sessão); a RPC é SECURITY DEFINER e escopada por clínica.
 * 5. `authorization_id` preenchido, com `authorizations.procedure_code` —
 *    exceto no Treino ABA, que não tem guia única: o par
 *    (procedimento, quantidade) sai do rateio em `aba_training_consumptions`
 * 6. preço vigente em `insurer_price_tables` pra esse `(insurer_id, procedure_code)`
 *    na data da sessão
 *
 * Sessão que falha só no critério 4 (sem evolução ainda) é ignorada em
 * silêncio aqui — já é visível na métrica "Sessões sem evolução"
 * (`lib/session-note-pending.ts`) da home de faturamento. Sessão que passa
 * nos critérios 1-4 mas falha no 5 ou 6 é uma inconsistência, com motivo.
 */
export async function computeCompetenceEligibility(
  supabase: SupabaseClient<Database>,
  insurerId: string,
  monthStr: string,
): Promise<CompetenceEligibility> {
  const monthStart = `${monthStr}-01`;
  const monthStartUtc = zonedDateTimeToUtc(monthStart, "00:00", CLINIC_TIMEZONE).toISOString();
  const monthEndUtc = zonedDateTimeToUtc(
    nextMonthStartOf(monthStr),
    "00:00",
    CLINIC_TIMEZONE,
  ).toISOString();

  const { data: insuredPatients } = await supabase
    .from("patient_insurance")
    .select("patient_id")
    .eq("insurer_id", insurerId)
    .eq("is_private", false);

  const patientIds = [...new Set((insuredPatients ?? []).map((p) => p.patient_id))];
  if (patientIds.length === 0) {
    return { eligible: [], inconsistent: [] };
  }

  const [{ data: candidates }, { data: priceRows }] = await Promise.all([
    supabase
      .from("appointments")
      .select(
        "id, starts_at, authorization_id, patients(full_name), authorizations(procedure_code), aba_training_consumptions(units, authorizations(procedure_code, patient_insurance(insurer_id)))",
      )
      .eq("status", "realizada")
      .in("patient_id", patientIds)
      .gte("starts_at", monthStartUtc)
      .lt("starts_at", monthEndUtc),
    supabase
      .from("insurer_price_tables")
      .select("procedure_code, price, valid_from, valid_to")
      .eq("insurer_id", insurerId),
  ]);

  // Critério 4: evolução assinada. `faturamento` não tem SELECT direto em
  // session_notes (RLS), então a checagem passa pela RPC SECURITY DEFINER.
  const pending = await pendingNoteIds(
    supabase,
    (candidates ?? []).map((a) => a.id),
  );

  const eligible: EligibleSession[] = [];
  const inconsistent: InconsistentSession[] = [];

  for (const appt of candidates ?? []) {
    if (pending.has(appt.id)) continue;

    const patientName = (appt.patients as { full_name: string } | null)?.full_name ?? "Paciente";

    const sessionDateForAppt = civilDateInTimeZone(new Date(appt.starts_at), CLINIC_TIMEZONE);

    if (!appt.authorization_id) {
      // Treino ABA: sem guia única, mas com rateio gravado no fechamento.
      // Cada guia que pagou vira uma linha própria, no preço do seu
      // procedimento — é o que "faturar a somatória das três" significa.
      const unitsByProcedure = new Map<string, number>();
      for (const row of (appt.aba_training_consumptions ?? []) as unknown as {
        units: number;
        authorizations: { procedure_code: string; patient_insurance: { insurer_id: string } | null } | null;
      }[]) {
        const procedureCode = row.authorizations?.procedure_code;
        // Guia de outro convênio do mesmo paciente não entra nesta competência.
        if (!procedureCode || row.authorizations?.patient_insurance?.insurer_id !== insurerId) continue;
        unitsByProcedure.set(procedureCode, (unitsByProcedure.get(procedureCode) ?? 0) + row.units);
      }

      if (unitsByProcedure.size === 0) {
        inconsistent.push({
          appointmentId: appt.id,
          patientName,
          startsAt: appt.starts_at,
          reason: "Sem autorização vinculada",
        });
        continue;
      }

      for (const [procedureCode, units] of unitsByProcedure) {
        const abaPrice = (priceRows ?? []).find(
          (p) =>
            p.procedure_code === procedureCode &&
            p.valid_from <= sessionDateForAppt &&
            (!p.valid_to || p.valid_to >= sessionDateForAppt),
        );

        if (!abaPrice) {
          inconsistent.push({
            appointmentId: appt.id,
            patientName,
            startsAt: appt.starts_at,
            reason: `Sem preço cadastrado para ${procedureCode}`,
          });
          continue;
        }

        eligible.push({
          appointmentId: appt.id,
          patientName,
          startsAt: appt.starts_at,
          procedureCode,
          amount: Number(abaPrice.price) * units,
          quantity: units,
        });
      }
      continue;
    }

    const authorization = appt.authorizations as { procedure_code: string } | null;

    if (!authorization) {
      inconsistent.push({
        appointmentId: appt.id,
        patientName,
        startsAt: appt.starts_at,
        reason: "Sem autorização vinculada",
      });
      continue;
    }

    const sessionDate = sessionDateForAppt;
    const price = (priceRows ?? []).find(
      (p) =>
        p.procedure_code === authorization.procedure_code &&
        p.valid_from <= sessionDate &&
        (!p.valid_to || p.valid_to >= sessionDate),
    );

    if (!price) {
      inconsistent.push({
        appointmentId: appt.id,
        patientName,
        startsAt: appt.starts_at,
        reason: `Sem preço cadastrado para ${authorization.procedure_code}`,
      });
      continue;
    }

    eligible.push({
      appointmentId: appt.id,
      patientName,
      startsAt: appt.starts_at,
      procedureCode: authorization.procedure_code,
      amount: Number(price.price),
      quantity: 1,
    });
  }

  return { eligible, inconsistent };
}
