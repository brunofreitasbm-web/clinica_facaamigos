// Fake pequeno do query builder do Supabase para os testes de caracterizacao de crons e webhooks.
// Registra cada consulta (tabela, operacao, filtros, payload) e devolve resultados programados.

export type FakeResult = { data?: unknown; error?: unknown; count?: number | null };
export type FakeOp = "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
export type FakeCall = {
  table: string;
  op: FakeOp;
  columns?: string;
  payload?: unknown;
  options?: unknown;
  filters: [string, ...unknown[]][];
  terminal: "maybeSingle" | "single" | null;
};
type Scripted = FakeResult | ((call: FakeCall) => FakeResult);

const FILTERS = ["eq", "neq", "in", "gt", "gte", "lt", "lte", "is", "not", "or", "order", "limit", "ilike", "like", "contains"];

export function createFakeSupabase() {
  const calls: FakeCall[] = [];
  const scripts = new Map<string, Scripted[]>();

  function key(table: string, op: FakeOp) {
    return `${table}:${op}`;
  }

  function resolveResult(call: FakeCall): FakeResult {
    const queue = scripts.get(key(call.table, call.op));
    if (!queue || queue.length === 0) return { data: null, error: null };
    const item = queue.length > 1 ? queue.shift()! : queue[0];
    return typeof item === "function" ? item(call) : item;
  }

  function builder(table: string, op: FakeOp, columns?: string, payload?: unknown, options?: unknown) {
    const call: FakeCall = { table, op, columns, payload, options, filters: [], terminal: null };
    calls.push(call);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b: any = {};
    for (const name of FILTERS) {
      b[name] = (...args: unknown[]) => {
        call.filters.push([name, ...args]);
        return b;
      };
    }
    b.select = (cols?: string) => {
      if (call.op === "select") call.columns = cols;
      return b;
    };
    b.maybeSingle = () => {
      call.terminal = "maybeSingle";
      return b;
    };
    b.single = () => {
      call.terminal = "single";
      return b;
    };
    b.then = (onOk: (v: unknown) => unknown, onErr: (e: unknown) => unknown) =>
      Promise.resolve()
        .then(() => {
          const r = resolveResult(call);
          return { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null };
        })
        .then(onOk, onErr);
    return b;
  }

  const client = {
    from(table: string) {
      return {
        select: (cols?: string, options?: unknown) => builder(table, "select", cols, undefined, options),
        insert: (payload: unknown, options?: unknown) => builder(table, "insert", undefined, payload, options),
        update: (payload: unknown) => builder(table, "update", undefined, payload),
        upsert: (payload: unknown, options?: unknown) => builder(table, "upsert", undefined, payload, options),
        delete: () => builder(table, "delete"),
      };
    },
    rpc(name: string, args?: unknown) {
      return builder(`rpc:${name}`, "rpc", undefined, args);
    },
  };

  return {
    client,
    calls,
    /** Programa os resultados de (tabela, operacao); o ultimo repete para as chamadas seguintes. */
    script(table: string, op: FakeOp, ...results: Scripted[]) {
      scripts.set(key(table, op), [...results]);
    },
    /** Programa uma RPC pelo nome. */
    scriptRpc(name: string, ...results: Scripted[]) {
      scripts.set(key(`rpc:${name}`, "rpc"), [...results]);
    },
    of(table: string, op?: FakeOp) {
      return calls.filter((c) => c.table === table && (!op || c.op === op));
    },
    reset() {
      calls.length = 0;
      scripts.clear();
    },
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
