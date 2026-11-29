// O `npm test` atual nao liga mock.module nem o alias "@/". Cada arquivo tests/crons-webhooks-*.test.ts
// roda seus casos (tests/crons-webhooks/*.cases.ts) em um processo filho com as flags necessarias.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

// Sem remover NODE_TEST_CONTEXT o filho se acha dentro do runner pai e sai com 0 sem rodar os casos.
function childEnv() {
  const env = { ...process.env, NODE_OPTIONS: "" };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

export function runCases(casesFile: string) {
  test(`casos de ${casesFile} (processo filho com mocks de modulo)`, () => {
    const res = spawnSync(
      process.execPath,
      [
        "--import",
        "./tests/helpers/crons-webhooks-register.mjs",
        "--experimental-strip-types",
        "--experimental-test-module-mocks",
        "--test",
        `tests/crons-webhooks/${casesFile}`,
      ],
      { cwd: ROOT, encoding: "utf8", env: childEnv(), timeout: 120_000 },
    );
    const out = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
    assert.equal(res.status, 0, out);
  });
}
