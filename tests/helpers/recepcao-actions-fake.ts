// Fake mínimo do client do Supabase para os testes de caracterização de app/recepcao/*actions.ts.
// Registra cada consulta executada (tabela, operação, filtros, payload) e devolve dados programados.
import { mock } from "node:test";
import { register } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { resolve as resolvePath, dirname } from "node:path";

export type Filter = { method: string; args: unknown[] };
export type Call = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  filters: Filter[];
  payload?: unknown;
  columns?: string;
  selectOpts?: unknown;
  upsertOpts?: unknown;
  mode: "many" | "single" | "maybeSingle";
};
export type Result = { data?: unknown; error?: unknown; count?: number | null };
type Responder = Result | ((call: Call) => Result);

const FILTER_METHODS = [
  "eq", "neq", "in", "is", "not", "gte", "gt", "lte", "lt", "like", "ilike", "or", "order", "limit", "match", "contains", "range",
];

export class FakeSupabase {
  /** Consultas na ordem em que foram executadas (await). */
  log: Call[] = [];
  rpcLog: { fn: string; args: unknown }[] = [];
  storageLog: { bucket: string; op: string; args: unknown[] }[] = [];
  user: { id: string } | null;
  private queues = new Map<string, Responder[]>();
  private fixed = new Map<string, Responder>();
  rpcResponses = new Map<string, Result>();
  storageErrors = new Map<string, unknown>();

  constructor(user: { id: string } | null = { id: "user-1" }) {
    this.user = user;
  }

  /** Resposta fixa para toda consulta `tabela.operacao`. */
  on(table: string, op: Call["op"], res: Responder): this {
    this.fixed.set(`${table}.${op}`, res);
    return this;
  }
  /** Respostas consumidas em ordem (a última se repete). */
  queue(table: string, op: Call["op"], ...res: Responder[]): this {
    this.queues.set(`${table}.${op}`, res);
    return this;
  }

  private resolve(call: Call): Result {
    const key = `${call.table}.${call.op}`;
    const q = this.queues.get(key);
    let r: Responder | undefined;
    if (q && q.length) r = q.length > 1 ? q.shift() : q[0];
    else r = this.fixed.get(key);
    const out = typeof r === "function" ? r(call) : (r ?? {});
    let data = out.data === undefined ? null : out.data;
    if (call.mode !== "many" && Array.isArray(data)) data = data[0] ?? null;
    return { data, error: out.error ?? null, count: out.count ?? null };
  }

  of(call: Call): Result {
    this.log.push(call);
    return this.resolve(call);
  }

  from(table: string) {
    return new FakeBuilder(this, table);
  }

  rpc(fn: string, args?: unknown) {
    this.rpcLog.push({ fn, args });
    const r = this.rpcResponses.get(fn) ?? {};
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  }

  auth = {
    getUser: async () => ({ data: { user: this.user } }),
  };

  storage = {
    from: (bucket: string) => ({
      copy: async (...args: unknown[]) => {
        this.storageLog.push({ bucket, op: "copy", args });
        return { error: this.storageErrors.get("copy") ?? null };
      },
      remove: async (...args: unknown[]) => {
        this.storageLog.push({ bucket, op: "remove", args });
        return { error: null };
      },
      upload: async (...args: unknown[]) => {
        this.storageLog.push({ bucket, op: "upload", args });
        return { error: this.storageErrors.get("upload") ?? null };
      },
    }),
  };

  calls(table: string, op?: Call["op"]): Call[] {
    return this.log.filter((c) => c.table === table && (!op || c.op === op));
  }
}

export class FakeBuilder {
  call: Call;
  private db: FakeSupabase;
  constructor(db: FakeSupabase, table: string) {
    this.db = db;
    this.call = { table, op: "select", filters: [], mode: "many" };
    for (const m of FILTER_METHODS) {
      (this as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => {
        this.call.filters.push({ method: m, args });
        return this;
      };
    }
  }
  select(columns?: string, opts?: unknown) {
    if (this.call.op === "select") {
      this.call.columns = columns;
      this.call.selectOpts = opts;
    }
    return this;
  }
  insert(payload: unknown) {
    this.call.op = "insert";
    this.call.payload = payload;
    return this;
  }
  update(payload: unknown) {
    this.call.op = "update";
    this.call.payload = payload;
    return this;
  }
  upsert(payload: unknown, opts?: unknown) {
    this.call.op = "upsert";
    this.call.payload = payload;
    this.call.upsertOpts = opts;
    return this;
  }
  delete() {
    this.call.op = "delete";
    return this;
  }
  single() {
    this.call.mode = "single";
    return this.run();
  }
  maybeSingle() {
    this.call.mode = "maybeSingle";
    return this.run();
  }
  private run() {
    return Promise.resolve(this.db.of(this.call));
  }
  then(onFulfilled: (v: Result) => unknown, onRejected?: (e: unknown) => unknown) {
    return this.run().then(onFulfilled, onRejected);
  }
}

/** Argumentos do primeiro filtro registrado com esse método (e coluna, se informada). */
export function filterOf(call: Call, method: string, col?: string): unknown[] | undefined {
  return call.filters.find((f) => f.method === method && (col === undefined || f.args[0] === col))?.args;
}

export type Env = {
  server: FakeSupabase;
  admin: FakeSupabase;
  revalidated: string[];
};

/** Estado mutável: os mocks de módulo delegam para cá, então cada teste troca o fake sem reimportar. */
export const env: Env = { server: new FakeSupabase(), admin: new FakeSupabase(), revalidated: [] };

export function resetEnv(opts: { user?: { id: string } | null } = {}) {
  env.server = new FakeSupabase(opts.user === undefined ? { id: "user-1" } : opts.user);
  env.admin = new FakeSupabase();
  env.revalidated = [];
}

/** Registra os mocks comuns (next/cache e os dois clients). Chamar ANTES de importar o módulo de produção. */
export function installCommonMocks() {
  register("./recepcao-actions-loader.mjs", import.meta.url);
  const nextCache = pathToFileURL(resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "..", "node_modules", "next", "cache.js")).href;
  mock.module(nextCache, {
    namedExports: {
      revalidatePath: (p: string, type?: string) => {
        env.revalidated.push(type ? `${p}|${type}` : p);
      },
    },
  });
  mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => env.server } });
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => env.admin } });
}
