// Fake mínimo do client Supabase para os testes de caracterização do alvo
// "acolhimento-drafts": registra cada chamada (tabela, operação, payload,
// filtros) numa linha do tempo compartilhada e devolve dados programados.
import { mock } from "node:test";
import { register } from "node:module";

// `next/cache` e `next/server` não têm "exports" no pacote: o Node ESM só
// resolve com ".js". Este hook faz o import sem extensão dos módulos de
// produção chegar ao mesmo arquivo que os mocks abaixo substituem.
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { if (s === "next/cache" || s === "next/server" || s === "next/headers") return n(s + ".js", c); return n(s, c); }`,
    ),
);

export type Resp = { data?: unknown; error?: { message: string; code?: string } | null; count?: number | null };
export type Responder = Resp | ((call: Call) => Resp);
export type Op = "select" | "insert" | "update" | "upsert" | "delete";

export type Call = {
  kind: "db";
  client: string;
  table: string;
  op: Op;
  payload?: unknown;
  filters: Array<[string, ...unknown[]]>;
  select?: string;
  selectOpts?: unknown;
  mode: "many" | "single" | "maybeSingle";
};
export type TimelineEntry = Call | { kind: string; client?: string; [k: string]: unknown };
export type Timeline = TimelineEntry[];

const NO_ROWS = { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" };

class Builder implements PromiseLike<Resp> {
  private call: Call;
  private owner: FakeSupabase;
  constructor(owner: FakeSupabase, table: string) {
    this.owner = owner;
    this.call = { kind: "db", client: owner.name, table, op: "select", filters: [], mode: "many" };
  }
  select(cols?: string, opts?: unknown) {
    this.call.select = cols ?? "*";
    this.call.selectOpts = opts;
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
  upsert(payload: unknown) {
    this.call.op = "upsert";
    this.call.payload = payload;
    return this;
  }
  delete() {
    this.call.op = "delete";
    return this;
  }
  single() {
    this.call.mode = "single";
    return this;
  }
  maybeSingle() {
    this.call.mode = "maybeSingle";
    return this;
  }
  private f(name: string, ...args: unknown[]) {
    this.call.filters.push([name, ...args]);
    return this;
  }
  eq(c: string, v: unknown) {
    return this.f("eq", c, v);
  }
  neq(c: string, v: unknown) {
    return this.f("neq", c, v);
  }
  in(c: string, v: unknown) {
    return this.f("in", c, v);
  }
  is(c: string, v: unknown) {
    return this.f("is", c, v);
  }
  not(c: string, o: string, v: unknown) {
    return this.f("not", c, o, v);
  }
  ilike(c: string, v: unknown) {
    return this.f("ilike", c, v);
  }
  like(c: string, v: unknown) {
    return this.f("like", c, v);
  }
  limit(n: number) {
    return this.f("limit", n);
  }
  order(c: string, o?: unknown) {
    return this.f("order", c, o);
  }
  then<T1 = Resp, T2 = never>(
    onfulfilled?: ((value: Resp) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.owner.execute(this.call)).then(onfulfilled, onrejected);
  }
}

export class FakeSupabase {
  responders = new Map<string, Responder[]>();
  rpcResponders = new Map<string, Responder>();
  storageResponders = new Map<string, Responder>();
  user: { id: string } | null = { id: "user-1" };
  name: string;
  log: Timeline;
  constructor(name: string, log: Timeline) {
    this.name = name;
    this.log = log;
  }

  /** Programa a resposta de `tabela.op`. Várias chamadas seguidas consomem a fila; a última fica valendo. */
  on(table: string, op: Op, resp: Responder) {
    const key = `${table}:${op}`;
    this.responders.set(key, [...(this.responders.get(key) ?? []), resp]);
    return this;
  }
  onRpc(name: string, resp: Responder) {
    this.rpcResponders.set(name, resp);
    return this;
  }
  onStorage(op: "copy" | "remove" | "upload" | "createSignedUrl", resp: Responder) {
    this.storageResponders.set(op, resp);
    return this;
  }

  execute(call: Call): Resp {
    this.log.push(call);
    const queue = this.responders.get(`${call.table}:${call.op}`);
    let r: Resp = { data: null, error: null };
    if (queue && queue.length > 0) {
      const item = queue.length > 1 ? queue.shift()! : queue[0];
      r = typeof item === "function" ? item(call) : item;
    }
    const out: Resp = { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null };
    if (!out.error && call.mode === "single" && (out.data == null || (Array.isArray(out.data) && out.data.length === 0))) {
      out.error = NO_ROWS;
    }
    return out;
  }

  from(table: string) {
    return new Builder(this, table);
  }

  auth = {
    getUser: async () => ({ data: { user: this.user }, error: null }),
  };

  rpc(name: string, args: unknown) {
    this.log.push({ kind: "rpc", client: this.name, name, args });
    const r = this.rpcResponders.get(name);
    const resp = typeof r === "function" ? r({} as Call) : (r ?? { data: null, error: null });
    return Promise.resolve({ data: resp.data ?? null, error: resp.error ?? null });
  }

  storage = {
    from: (bucket: string) => {
      const run = (op: string, args: unknown[], dflt: Resp) => {
        this.log.push({ kind: "storage", client: this.name, bucket, op, args });
        const r = this.storageResponders.get(op);
        const resp = typeof r === "function" ? r({} as Call) : (r ?? dflt);
        return Promise.resolve({ data: resp.data ?? dflt.data ?? null, error: resp.error ?? null });
      };
      return {
        copy: (src: string, dst: string) => run("copy", [src, dst], { data: {} }),
        remove: (paths: string[]) => run("remove", [paths], { data: [] }),
        upload: (path: string, body: unknown, opts: unknown) => run("upload", [path, body, opts], { data: { path } }),
        createSignedUrl: (path: string, ttl: number) =>
          run("createSignedUrl", [path, ttl], { data: { signedUrl: `https://signed.example/${path}?ttl=${ttl}` } }),
      };
    },
  };
}

export type Harness = ReturnType<typeof installCommonMocks>;

/**
 * Instala UMA vez por arquivo os mocks comuns (next/cache, next/server, clients
 * Supabase). Os mocks apontam para `ctx`, que `reset()` recria a cada teste:
 * o módulo de produção (importado uma única vez) enxerga o estado novo.
 */
export function installCommonMocks() {
  const ctx = {
    log: [] as Timeline,
    user: null as unknown as FakeSupabase,
    admin: null as unknown as FakeSupabase,
    revalidated: [] as string[],
    afterCallbacks: [] as Array<() => unknown>,
    reset() {
      ctx.log = [];
      ctx.user = new FakeSupabase("user", ctx.log);
      ctx.admin = new FakeSupabase("admin", ctx.log);
      ctx.revalidated = [];
      ctx.afterCallbacks = [];
    },
    /** Programa o perfil lido por `requireStaff`. */
    asRole(role: string | null, active: boolean | null = true) {
      ctx.user.on("profiles", "select", { data: role ? { role, active } : null });
    },
    calls(filter: { client?: string; table?: string; op?: Op }) {
      return ctx.log.filter(
        (e): e is Call =>
          e.kind === "db" &&
          (!filter.client || e.client === filter.client) &&
          (!filter.table || (e as Call).table === filter.table) &&
          (!filter.op || (e as Call).op === filter.op),
      );
    },
    events(kind: string) {
      return ctx.log.filter((e) => e.kind === kind);
    },
  };
  ctx.reset();

  mock.module("next/cache.js", { namedExports: { revalidatePath: (p: string) => void ctx.revalidated.push(p) } });
  mock.module("next/server.js", { namedExports: { after: (fn: () => unknown) => void ctx.afterCallbacks.push(fn) } });
  mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => ctx.user } });
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => ctx.admin } });
  return ctx;
}

export function filterOf(call: Call, name: string, column?: string) {
  return call.filters.find((f) => f[0] === name && (column === undefined || f[1] === column));
}
