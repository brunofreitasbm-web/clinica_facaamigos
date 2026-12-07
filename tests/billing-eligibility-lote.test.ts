// Elegibilidade e totais do faturamento com a checagem de evolução em lote.
// Os valores esperados são os do código anterior (uma RPC por sessão): o fake
// atende as duas formas de consulta, então o mesmo cenário vale para as duas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeCompetenceEligibility, pendingNoteIds } from "../lib/billing-eligibility.ts";
import { getCurrentCompetenceOverview } from "../app/faturamento/overview-data.ts";
import { civilDateInTimeZone } from "../lib/timezone.ts";
import { CLINIC_TIMEZONE } from "../lib/constants.ts";

type Row = Record<string, unknown>;

const month = civilDateInTimeZone(new Date(), CLINIC_TIMEZONE).slice(0, 7);
const at = `${month}-10T15:00:00.000Z`;

const auths: Record<string, Row> = {
  g1: { id: "g1", guide_number: "111", procedure_code: "FONO", patient_insurance: { insurer_id: "ins1" } },
  g2: { id: "g2", guide_number: "222", procedure_code: "SEMPRECO", patient_insurance: { insurer_id: "ins1" } },
  g3: { id: "g3", guide_number: "333", procedure_code: "TO", patient_insurance: { insurer_id: "ins1" } },
  gx: { id: "gx", guide_number: "999", procedure_code: "FONO", patient_insurance: { insurer_id: "ins2" } },
};
const consumptions: Record<string, { units: number; authorization_id: string }[]> = {
  aba: [
    { units: 2, authorization_id: "g1" },
    { units: 1, authorization_id: "g3" },
    { units: 1, authorization_id: "gx" },
  ],
};
const appt = (id: string, authorization_id: string | null): Row => ({
  id,
  starts_at: at,
  checkout_at: at,
  patient_id: "p1",
  authorization_id,
  patients: { full_name: "Criança" },
  therapist: null,
});
const appointments = [
  appt("ok", "g1"),
  appt("pendente", "g1"),
  appt("sem-guia", null),
  appt("guia-invisivel", "nao-existe"),
  appt("sem-preco", "g2"),
  appt("aba", null),
];
const pendingIds = new Set(["pendente"]);
const prices = [
  { insurer_id: "ins1", procedure_code: "FONO", price: "50.5", valid_from: "2000-01-01", valid_to: null },
  { insurer_id: "ins1", procedure_code: "TO", price: "40", valid_from: "2000-01-01", valid_to: null },
];

function fake(rpcError?: string) {
  const rpcCalls: string[] = [];
  const rowsFor = (table: string, filters: Map<string, unknown>): Row[] => {
    if (table === "insurers") return [{ id: "ins1", name: "Plano A" }];
    if (table === "patient_insurance") {
      const rows = [{ patient_id: "p1", insurer_id: "ins1" }];
      return filters.has("insurer_id") ? rows.filter((r) => r.insurer_id === filters.get("insurer_id")) : rows;
    }
    if (table === "appointments") {
      return appointments.map((a) => ({
        ...a,
        authorizations: auths[a.authorization_id as string] ?? null,
        aba_training_consumptions: (consumptions[a.id as string] ?? []).map((c) => ({
          units: c.units,
          authorizations: auths[c.authorization_id],
        })),
      }));
    }
    if (table === "insurer_price_tables") return prices;
    if (table === "authorizations") {
      const id = filters.get("id");
      return (Array.isArray(id) ? id : [id]).map((i) => auths[i as string]).filter(Boolean);
    }
    if (table === "aba_training_consumptions") {
      return (consumptions[filters.get("appointment_id") as string] ?? []).map((c) => ({
        units: c.units,
        authorizations: auths[c.authorization_id],
      }));
    }
    return [];
  };

  const client = {
    from(table: string) {
      const filters = new Map<string, unknown>();
      const q: Row = {
        select: () => q,
        gte: () => q,
        lt: () => q,
        not: () => q,
        order: () => q,
        eq: (col: string, v: unknown) => (filters.set(col, v), q),
        in: (col: string, v: unknown) => (filters.set(col, v), q),
        maybeSingle: async () => ({ data: rowsFor(table, filters)[0] ?? null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rowsFor(table, filters) }).then(res),
      };
      return q;
    },
    async rpc(fn: string, args: { p_appointment_id?: string; p_appointment_ids?: string[] }) {
      rpcCalls.push(fn);
      if (rpcError) return { data: null, error: { message: rpcError } };
      if (fn === "session_note_pending") return { data: pendingIds.has(args.p_appointment_id!), error: null };
      return {
        data: args.p_appointment_ids!.map((id) => ({ appointment_id: id, is_pending: pendingIds.has(id) })),
        error: null,
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, rpcCalls };
}

const line = (appointmentId: string, procedureCode: string, amount: number, quantity: number) => ({
  appointmentId,
  patientName: "Criança",
  startsAt: at,
  procedureCode,
  amount,
  quantity,
});
const issue = (appointmentId: string, reason: string) => ({
  appointmentId,
  patientName: "Criança",
  startsAt: at,
  reason,
});

test("elegível, evolução pendente, sem guia, sem preço e Treino ABA", async () => {
  const { client, rpcCalls } = fake();
  assert.deepEqual(await computeCompetenceEligibility(client, "ins1", month), {
    eligible: [line("ok", "FONO", 50.5, 1), line("aba", "FONO", 101, 2), line("aba", "TO", 40, 1)],
    inconsistent: [
      issue("sem-guia", "Sem autorização vinculada"),
      issue("guia-invisivel", "Sem autorização vinculada"),
      issue("sem-preco", "Sem preço cadastrado para SEMPRECO"),
    ],
  });
  assert.deepEqual(rpcCalls, ["session_notes_pending_status"]);
});

test("totais da home: faturáveis e bloqueadas", async () => {
  const o = await getCurrentCompetenceOverview(fake().client, "c1");
  assert.equal(o.sessionsRealized, 6);
  assert.equal(o.billableCount, 4);
  assert.equal(o.billableAmount, 191.5);
  assert.deepEqual(
    o.blocked.map((b) => [b.appointmentId, b.guideNumber, b.amount]),
    [["pendente", "111", 50.5]],
  );
});

test("lote em blocos de 1000", async () => {
  const { client, rpcCalls } = fake();
  const ids = Array.from({ length: 2001 }, (_, i) => `x${i}`);
  ids[2000] = "pendente";
  assert.deepEqual([...(await pendingNoteIds(client, ids))], ["pendente"]);
  assert.equal(rpcCalls.length, 3);
});

test("erro na RPC não vira 'tudo faturável'", async () => {
  await assert.rejects(computeCompetenceEligibility(fake("falhou").client, "ins1", month), /falhou/);
});
