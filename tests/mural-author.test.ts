// tests/mural-author.test.ts
// Autor dos posts programados do mural: perfil dedicado "Equipe FaçaAmigos" por
// clínica, criado uma única vez (usuário sem login, perfil inativo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BROADCAST_AUTHOR_NAME, ensureBroadcastAuthor } from "../lib/mural-author.ts";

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
