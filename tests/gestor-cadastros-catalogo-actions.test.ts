// Caracterização das actions dos catálogos do gestor (especialidades, comportamentos, intervenções,
// modalidades de AT): validações, mensagens de erro, gravações e revalidatePath. Sem banco, sem rede.
import { test, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, installCommonMocks, filterOf } from "./helpers/recepcao-actions-fake.ts";

const CLINIC = "c0000000-0000-0000-0000-000000000001";

type Action = (...args: never[]) => Promise<{ success: boolean; error?: string }>;
type Mod = Record<string, Action>;

const fd = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

const mods: Record<string, Mod> = {};

before(async () => {
  installCommonMocks();
  mods.especialidades = (await import("@/app/gestor/cadastros/especialidades/actions")) as unknown as Mod;
  mods.comportamentos = (await import("@/app/gestor/cadastros/comportamentos/actions")) as unknown as Mod;
  mods.intervencoes = (await import("@/app/gestor/cadastros/intervencoes/actions")) as unknown as Mod;
  mods.modalidades = (await import("@/app/gestor/cadastros/modalidades-at/actions")) as unknown as Mod;
});
beforeEach(() => resetEnv());
after(() => mock.reset());

const call = (mod: string, name: string, ...args: unknown[]) => (mods[mod][name] as (...a: unknown[]) => ReturnType<Action>)(...args);

test("cada arquivo exporta exatamente as mesmas actions de antes", () => {
  assert.deepEqual(Object.keys(mods.especialidades).sort(), ["createSpecialty", "renameSpecialtyLabel", "toggleSpecialtyActive"]);
  assert.deepEqual(Object.keys(mods.comportamentos).sort(), ["createBehavior", "renameBehaviorLabel", "toggleBehaviorActive"]);
  assert.deepEqual(Object.keys(mods.intervencoes).sort(), ["createIntervention", "renameInterventionLabel", "toggleInterventionActive"]);
  assert.deepEqual(Object.keys(mods.modalidades).sort(), ["createAtModality", "toggleAtModalityActive"]);
});

const SLUG_CATALOGS = [
  { mod: "especialidades", table: "specialties", path: "/gestor/cadastros/especialidades", create: "createSpecialty", rename: "renameSpecialtyLabel", toggle: "toggleSpecialtyActive", noName: "Dê um nome à especialidade.", dup: "Já existe uma especialidade com um nome muito parecido.", denied: "Você não tem permissão para cadastrar especialidades.", renameFail: "Não foi possível renomear esta especialidade.", toggleFail: "Não foi possível atualizar esta especialidade.", discipline: false },
  { mod: "comportamentos", table: "behavior_catalog", path: "/gestor/cadastros/comportamentos", create: "createBehavior", rename: "renameBehaviorLabel", toggle: "toggleBehaviorActive", noName: "Dê um nome ao comportamento.", dup: "Já existe um comportamento com um nome muito parecido.", denied: "Você não tem permissão para cadastrar comportamentos.", renameFail: "Não foi possível renomear este comportamento.", toggleFail: "Não foi possível atualizar este comportamento.", discipline: true },
  { mod: "intervencoes", table: "intervention_catalog", path: "/gestor/cadastros/intervencoes", create: "createIntervention", rename: "renameInterventionLabel", toggle: "toggleInterventionActive", noName: "Dê um nome à intervenção.", dup: "Já existe uma intervenção com um nome muito parecido.", denied: "Você não tem permissão para cadastrar intervenções.", renameFail: "Não foi possível renomear esta intervenção.", toggleFail: "Não foi possível atualizar esta intervenção.", discipline: true },
];

for (const c of SLUG_CATALOGS) {
  test(`${c.mod}: criar grava clinic_id, value (slug) e label, e revalida`, async () => {
    const r = await call(c.mod, c.create, fd({ label: "  Terapia Ocupacional ", discipline: " aba " }));
    assert.deepEqual(r, { success: true });
    const [ins] = env.server.calls(c.table, "insert");
    const expected: Record<string, unknown> = { clinic_id: CLINIC, value: "terapia_ocupacional", label: "Terapia Ocupacional" };
    if (c.discipline) expected.discipline = "aba";
    assert.deepEqual(ins.payload, expected);
    assert.deepEqual(env.revalidated, [c.path]);
  });

  if (c.discipline) {
    test(`${c.mod}: disciplina vazia grava null`, async () => {
      await call(c.mod, c.create, fd({ label: "Foco" }));
      assert.equal((env.server.calls(c.table, "insert")[0].payload as { discipline: unknown }).discipline, null);
    });
  }

  test(`${c.mod}: sem nome não toca o banco`, async () => {
    assert.deepEqual(await call(c.mod, c.create, fd({ label: "   " })), { success: false, error: c.noName });
    assert.deepEqual(await call(c.mod, c.create, new FormData()), { success: false, error: c.noName });
    assert.equal(env.server.log.length, 0);
    assert.deepEqual(env.revalidated, []);
  });

  test(`${c.mod}: nome sem letras ou números é inválido (slug vazio ou curto)`, async () => {
    for (const label of ["!!!", "a"]) {
      assert.deepEqual(await call(c.mod, c.create, fd({ label })), { success: false, error: "Nome inválido — use letras ou números." });
    }
    assert.equal(env.server.log.length, 0);
  });

  test(`${c.mod}: erro 23505 vira duplicidade; outro erro vira falta de permissão; sem revalidar`, async () => {
    env.server.on(c.table, "insert", { error: { code: "23505" } });
    assert.deepEqual(await call(c.mod, c.create, fd({ label: "Foco" })), { success: false, error: c.dup });
    env.server.on(c.table, "insert", { error: { code: "42501" } });
    assert.deepEqual(await call(c.mod, c.create, fd({ label: "Foco" })), { success: false, error: c.denied });
    assert.deepEqual(env.revalidated, []);
  });

  test(`${c.mod}: renomear só atualiza o label (nunca o value) e revalida`, async () => {
    assert.deepEqual(await call(c.mod, c.rename, "id-1", fd({ label: " Novo " })), { success: true });
    const [upd] = env.server.calls(c.table, "update");
    assert.deepEqual(upd.payload, { label: "Novo" });
    assert.deepEqual(filterOf(upd, "eq", "id"), ["id", "id-1"]);
    assert.deepEqual(env.revalidated, [c.path]);
  });

  test(`${c.mod}: renomear sem nome ou com erro devolve a mensagem certa`, async () => {
    assert.deepEqual(await call(c.mod, c.rename, "id-1", fd({ label: " " })), { success: false, error: c.noName });
    assert.equal(env.server.log.length, 0);
    env.server.on(c.table, "update", { error: { code: "x" } });
    assert.deepEqual(await call(c.mod, c.rename, "id-1", fd({ label: "Novo" })), { success: false, error: c.renameFail });
    assert.deepEqual(env.revalidated, []);
  });

  test(`${c.mod}: ativar/desativar atualiza active por id; erro traz a mensagem`, async () => {
    assert.deepEqual(await call(c.mod, c.toggle, "id-2", false), { success: true });
    const [upd] = env.server.calls(c.table, "update");
    assert.deepEqual(upd.payload, { active: false });
    assert.deepEqual(filterOf(upd, "eq", "id"), ["id", "id-2"]);
    assert.deepEqual(env.revalidated, [c.path]);
    env.server.on(c.table, "update", { error: { code: "x" } });
    assert.deepEqual(await call(c.mod, c.toggle, "id-2", true), { success: false, error: c.toggleFail });
    assert.deepEqual(env.revalidated, [c.path]);
  });
}

const MOD_PATH = "/gestor/cadastros/modalidades-at";

test("modalidades-at: criar grava name e description (null se vazia) e revalida", async () => {
  assert.deepEqual(await call("modalidades", "createAtModality", fd({ name: " Escolar ", description: " na escola " })), { success: true });
  assert.deepEqual(env.server.calls("at_modalities", "insert")[0].payload, { clinic_id: CLINIC, name: "Escolar", description: "na escola" });
  await call("modalidades", "createAtModality", fd({ name: "Domiciliar" }));
  assert.deepEqual(env.server.calls("at_modalities", "insert")[1].payload, { clinic_id: CLINIC, name: "Domiciliar", description: null });
  assert.deepEqual(env.revalidated, [MOD_PATH, MOD_PATH]);
});

test("modalidades-at: sem nome não toca o banco; 23505 e demais erros têm mensagens próprias", async () => {
  assert.deepEqual(await call("modalidades", "createAtModality", fd({ name: " " })), { success: false, error: "Dê um nome à modalidade." });
  assert.equal(env.server.log.length, 0);
  env.server.on("at_modalities", "insert", { error: { code: "23505" } });
  assert.deepEqual(await call("modalidades", "createAtModality", fd({ name: "X" })), { success: false, error: "Já existe uma modalidade com esse nome." });
  env.server.on("at_modalities", "insert", { error: { code: "42501" } });
  assert.deepEqual(await call("modalidades", "createAtModality", fd({ name: "X" })), { success: false, error: "Você não tem permissão para cadastrar modalidades." });
  assert.deepEqual(env.revalidated, []);
});

test("modalidades-at: ativar/desativar", async () => {
  assert.deepEqual(await call("modalidades", "toggleAtModalityActive", "m-1", true), { success: true });
  const [upd] = env.server.calls("at_modalities", "update");
  assert.deepEqual(upd.payload, { active: true });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["id", "m-1"]);
  assert.deepEqual(env.revalidated, [MOD_PATH]);
  env.server.on("at_modalities", "update", { error: { code: "x" } });
  assert.deepEqual(await call("modalidades", "toggleAtModalityActive", "m-1", true), { success: false, error: "Não foi possível atualizar esta modalidade." });
});
