// tests/mural-author.test.ts
// Autor dos posts programados do mural: perfil dedicado "Equipe FaçaAmigos" por
// clínica, criado uma única vez (usuário sem login, perfil inativo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { adminBroadcastAuthorDeps, BROADCAST_AUTHOR_NAME, ensureBroadcastAuthor } from "../lib/mural-author.ts";

function fakeDeps(existing: string | null) {
  const calls: string[] = [];
  let stored = existing;
  return {
    calls,
    deps: {
      findAuthorId: async () => stored,
      createAuthUser: async () => {
        calls.push("createAuthUser");
        return "novo-id";
      },
      createProfile: async (id: string) => {
        calls.push(`createProfile:${id}`);
      },
      saveAuthorId: async (id: string) => {
        calls.push(`saveAuthorId:${id}`);
        stored = id;
      },
    },
  };
}

test("o nome do perfil dedicado é Equipe FaçaAmigos", () => {
  assert.equal(BROADCAST_AUTHOR_NAME, "Equipe FaçaAmigos");
});

test("com autor já cadastrado, devolve o id e não cria nada", async () => {
  const { deps, calls } = fakeDeps("autor-existente");
  assert.equal(await ensureBroadcastAuthor(deps), "autor-existente");
  assert.deepEqual(calls, []);
});

test("sem autor, cria usuário, perfil e grava o id, nessa ordem", async () => {
  const { deps, calls } = fakeDeps(null);
  assert.equal(await ensureBroadcastAuthor(deps), "novo-id");
  assert.deepEqual(calls, ["createAuthUser", "createProfile:novo-id", "saveAuthorId:novo-id"]);
});

test("a segunda chamada em sequência não recria o autor", async () => {
  const { deps, calls } = fakeDeps(null);
  await ensureBroadcastAuthor(deps);
  await ensureBroadcastAuthor(deps);
  assert.equal(calls.filter((c) => c === "createAuthUser").length, 1);
});

// Banco de mentira com o comportamento de produção: o gatilho handle_new_auth_user
// cria um perfil "terapeuta" ativo junto com o usuário, e o e-mail é único.
function fakeAdmin(opts: { orphan?: boolean } = {}) {
  type Row = Record<string, unknown>;
  const clinic: Row = { id: "c1", family_broadcast_author_id: null };
  const profiles: Row[] = [];
  const signUp = (email: string) => profiles.push({ id: "u1", email, role: "terapeuta", active: true });
  if (opts.orphan) signUp("mural-c1@equipe.invalid");
  const admin = {
    auth: {
      admin: {
        createUser: async ({ email }: { email: string }) => {
          if (profiles.some((p) => p.email === email)) {
            return { data: { user: null }, error: { message: "already registered" } };
          }
          signUp(email);
          return { data: { user: { id: "u1" } }, error: null };
        },
      },
    },
    from: (table: string) => {
      const rows = table === "clinics" ? [clinic] : profiles;
      return {
        select: () => ({
          eq: (col: string, value: unknown) => ({
            maybeSingle: async () => ({ data: rows.find((r) => r[col] === value) ?? null, error: null }),
          }),
        }),
        insert: async (row: Row) => {
          if (rows.some((r) => r.id === row.id)) return { error: { message: "duplicate key profiles_pkey" } };
          rows.push(row);
          return { error: null };
        },
        upsert: async (row: Row) => {
          const found = rows.find((r) => r.id === row.id);
          if (found) Object.assign(found, row);
          else rows.push(row);
          return { error: null };
        },
        update: (patch: Row) => ({
          eq: async (col: string, value: unknown) => {
            rows.filter((r) => r[col] === value).forEach((r) => Object.assign(r, patch));
            return { error: null };
          },
        }),
      };
    },
  };
  return { admin: admin as unknown as Parameters<typeof adminBroadcastAuthorDeps>[0], clinic, profiles };
}

for (const [name, orphan] of [
  ["perfil já criado pelo gatilho do cadastro não impede gravar o autor", false],
  ["usuário que sobrou de uma tentativa anterior é reaproveitado", true],
] as const) {
  test(name, async () => {
    const { admin, clinic, profiles } = fakeAdmin({ orphan });
    assert.equal(await ensureBroadcastAuthor(adminBroadcastAuthorDeps(admin, "c1")), "u1");
    assert.equal(clinic.family_broadcast_author_id, "u1");
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].full_name, BROADCAST_AUTHOR_NAME);
    assert.equal(profiles[0].active, false);
  });
}
