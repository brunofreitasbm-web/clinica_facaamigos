// Fake pequeno do cliente Supabase para os testes do alvo bots-faq-menu.
// Registra cada consulta (tabela, operação, filtros, payload) e devolve dados
// programados por regras: a primeira regra que casa vence.

export type DbCall = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  filters: Array<{ method: string; column: string; value: unknown }>;
  payload?: unknown;
  columns?: string;
  options?: unknown;
  terminal: "single" | "maybeSingle" | null;
};

export type DbResult = { data?: unknown; error?: { message: string; code?: string } | null };
type Result = DbResult | ((call: DbCall) => DbResult);
type Rule = { table: string; op: DbCall["op"]; match?: (call: DbCall) => boolean; result: Result; once: boolean; used: boolean };

export type StorageCall = { bucket: string; method: string; args: unknown[] };
type StorageRule = { method: string; result: unknown; once: boolean; used: boolean };

export function createFakeDb() {
  const calls: DbCall[] = [];
  const rpcCalls: Array<{ name: string; args: unknown }> = [];
  const storageCalls: StorageCall[] = [];
  const rules: Rule[] = [];
  const storageRules: StorageRule[] = [];
  const rpcResults = new Map<string, DbResult>();

  function resolve(call: DbCall): DbResult {
    const rule = rules.find((r) => !(r.once && r.used) && r.table === call.table && r.op === call.op && (!r.match || r.match(call)));
    let res: DbResult = { data: call.op === "select" ? [] : null, error: null };
    if (rule) {
      rule.used = true;
      res = typeof rule.result === "function" ? rule.result(call) : rule.result;
    }
    let data = res.data === undefined ? (call.op === "select" ? [] : null) : res.data;
    if (call.terminal && Array.isArray(data)) data = data[0] ?? null;
    return { data, error: res.error ?? null };
  }

  function builder(table: string, op: DbCall["op"], payload?: unknown, options?: unknown, columns?: string) {
    const call: DbCall = { table, op, filters: [], payload, options, columns, terminal: null };
    calls.push(call);
    const b: Record<string, unknown> = {};
    for (const method of ["eq", "neq", "in", "is", "not", "ilike", "like", "gte", "lte", "gt", "lt", "or", "contains"]) {
      b[method] = (column: string, value?: unknown, extra?: unknown) => {
        call.filters.push({ method, column, value: extra === undefined ? value : [value, extra] });
        return b;
      };
    }
    b.select = () => b;
    b.order = (column: string, opts?: unknown) => {
      call.filters.push({ method: "order", column, value: opts });
      return b;
    };
    b.limit = (n: number) => {
      call.filters.push({ method: "limit", column: "", value: n });
      return b;
    };
    b.single = () => {
      call.terminal = "single";
      return Promise.resolve(resolve(call));
    };
    b.maybeSingle = () => {
      call.terminal = "maybeSingle";
      return Promise.resolve(resolve(call));
    };
    b.then = (onFulfilled: (v: DbResult) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(resolve(call)).then(onFulfilled, onRejected);
    return b;
  }

  function storageBucket(bucket: string) {
    const make =
      (method: string, fallback: unknown) =>
      (...args: unknown[]) => {
        storageCalls.push({ bucket, method, args });
        const rule = storageRules.find((r) => !(r.once && r.used) && r.method === method);
        if (rule) {
          rule.used = true;
          return Promise.resolve(rule.result);
        }
        return Promise.resolve(fallback);
      };
    return {
      upload: make("upload", { data: {}, error: null }),
      remove: make("remove", { data: [], error: null }),
      list: make("list", { data: [], error: null }),
      move: make("move", { data: {}, error: null }),
      download: make("download", { data: null, error: { message: "sem arquivo" } }),
    };
  }

  const client = {
    from(table: string) {
      return {
        select: (columns?: string) => builder(table, "select", undefined, undefined, columns),
        insert: (payload: unknown) => builder(table, "insert", payload),
        update: (payload: unknown) => builder(table, "update", payload),
        upsert: (payload: unknown, options?: unknown) => builder(table, "upsert", payload, options),
        delete: () => builder(table, "delete"),
      };
    },
    rpc(name: string, args: unknown) {
      rpcCalls.push({ name, args });
      return Promise.resolve(rpcResults.get(name) ?? { data: null, error: null });
    },
    storage: { from: storageBucket },
  };

  return {
    client,
    calls,
    rpcCalls,
    storageCalls,
    when(table: string, op: DbCall["op"], result: Result, opts: { match?: (call: DbCall) => boolean; once?: boolean } = {}) {
      rules.push({ table, op, result, match: opts.match, once: opts.once ?? false, used: false });
    },
    whenStorage(method: string, result: unknown, opts: { once?: boolean } = {}) {
      storageRules.push({ method, result, once: opts.once ?? false, used: false });
    },
    /** Resultados em sequência (um por chamada); o último se repete. */
    whenStorageSeq(method: string, results: unknown[]) {
      results.forEach((result, i) => storageRules.push({ method, result, once: i < results.length - 1, used: false }));
    },
    whenRpc(name: string, result: DbResult) {
      rpcResults.set(name, result);
    },
    of(table: string, op?: DbCall["op"]) {
      return calls.filter((c) => c.table === table && (!op || c.op === op));
    },
    filterValue(call: DbCall, method: string, column: string) {
      return call.filters.find((f) => f.method === method && f.column === column)?.value;
    },
  };
}

export type FakeDb = ReturnType<typeof createFakeDb>;

/** Captura console.error/warn durante o teste (sem poluir a saída). */
export async function withConsoleCapture(fn: (logs: { errors: string[]; warns: string[] }) => Promise<void> | void) {
  const errors: string[] = [];
  const warns: string[] = [];
  const origError = console.error;
  const origWarn = console.warn;
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
  try {
    await fn({ errors, warns });
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
}
