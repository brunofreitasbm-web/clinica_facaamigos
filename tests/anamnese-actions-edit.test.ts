// updateAnamneseSection: só quem conduziu a anamnese edita; lista branca de campos; CID normalizado.
import { test, mock, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// `next/cache` não tem "exports": o Node ESM só resolve com ".js" (mesmo hook dos outros testes de action).
register(
  "data:text/javascript," +
    encodeURIComponent(`export async function resolve(s, c, n) { if (s === "next/cache") return n(s + ".js", c); return n(s, c); }`),
);

const state = {
  userId: "user-a" as string | null,
  existing: { id: "an-1", conducted_by: "user-a", structured: { chief_complaint: "antiga", school: "EMEI" } } as Record<string, unknown> | null,
  currentCid: "Z000" as string | null,
  patientUpdates: [] as Record<string, unknown>[],
  anamneseUpdates: [] as Record<string, unknown>[],
};

let A: typeof import("@/lib/anamnese-actions");

before(async () => {
  mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
  mock.module("@/lib/anamnese-access", { namedExports: { canConductFirstAssessment: async () => true } });
  mock.module("@/lib/supabase/server", {
    namedExports: {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: state.userId ? { id: state.userId } : null } }) },
        from: () => {
          const q: Record<string, unknown> = {};
          for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
          q.maybeSingle = async () => ({ data: state.existing });
          return q;
        },
      }),
    },
  });
  mock.module("@/lib/supabase/admin", {
    namedExports: {
      createAdminClient: () => ({
        from: (table: string) => ({
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { cid: state.currentCid } }) }) }),
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              (table === "patients" ? state.patientUpdates : state.anamneseUpdates).push(patch);
              return { error: null };
            },
          }),
        }),
      }),
    },
  });
  A = await import("@/lib/anamnese-actions");
});

beforeEach(() => {
  state.userId = "user-a";
  state.existing = { id: "an-1", conducted_by: "user-a", structured: { chief_complaint: "antiga", school: "EMEI" } };
  state.currentCid = "Z000";
  state.patientUpdates = [];
  state.anamneseUpdates = [];
});

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

test("quem conduziu retifica o CID (normalizado) na ficha do paciente", async () => {
  const r = await A.updateAnamneseSection("p1", "diagnostico", form({ cid: " f84.0 ", support_level: "2", comorbidities: "", medication: "", allergies: "" }));
  assert.deepEqual(r, { success: true });
  assert.equal(state.patientUpdates.length, 1);
  assert.equal(state.patientUpdates[0].cid, "F84.0");
  assert.equal(state.patientUpdates[0].comorbidities, null); // vazio limpa
  assert.equal(state.anamneseUpdates.length, 0);
});

test("outra pessoa (supervisor, outro terapeuta) é recusada e nada é gravado", async () => {
  state.userId = "user-b";
  const r = await A.updateAnamneseSection("p1", "diagnostico", form({ cid: "F84.0" }));
  assert.equal(r.success, false);
  assert.equal(state.patientUpdates.length + state.anamneseUpdates.length, 0);
});

test("CID inválido devolve erro e não grava", async () => {
  const r = await A.updateAnamneseSection("p1", "diagnostico", form({ cid: "autismo" }));
  assert.equal(r.success, false);
  assert.equal(state.patientUpdates.length, 0);
});

test("seção structured: faz merge só das chaves da seção e carimba a edição", async () => {
  const r = await A.updateAnamneseSection("p1", "queixa", form({ chief_complaint: "nova", complaint_history: "", school: "HACK" }));
  assert.deepEqual(r, { success: true });
  const s = state.anamneseUpdates[0].structured as Record<string, unknown>;
  assert.equal(s.chief_complaint, "nova");
  assert.equal(s.complaint_history, null);
  assert.equal(s.school, "EMEI"); // chave de outra seção intacta; campo fora da lista branca ignorado
  assert.equal(s.edited_by, "user-a");
  assert.equal(typeof s.edited_at, "string");
});

test("seção desconhecida e sessão expirada", async () => {
  assert.equal((await A.updateAnamneseSection("p1", "x", form({}))).success, false);
  state.userId = null;
  assert.equal((await A.updateAnamneseSection("p1", "queixa", form({}))).success, false);
});

test("CID legado fora do padrão, sem alteração, não trava o salvamento dos outros campos", async () => {
  state.currentCid = "CID 11 F6A02 x";
  const r = await A.updateAnamneseSection("p1", "diagnostico", form({ cid: "CID 11 F6A02 x", support_level: "1" }));
  assert.deepEqual(r, { success: true });
  assert.equal("cid" in state.patientUpdates[0], false);
  assert.equal(state.patientUpdates[0].support_level, "1");
});
