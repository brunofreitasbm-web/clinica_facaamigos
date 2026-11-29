// Fake mínimo do query builder do Supabase para os testes de caracterização da Fila.
// Registra cada consulta (tabela, operação, colunas, filtros, payload) e devolve dados programados.
// Os filtros NÃO são aplicados: quem programa a resposta decide o que "o banco devolveu"; o teste
// afirma depois quais filtros foram pedidos.

export type FakeFilter = { method: string; args: unknown[] };

export type FakeCall = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  select: string | null;
  payload: unknown;
  options: unknown;
  filters: FakeFilter[];
  terminal: "all" | "maybeSingle" | "single";
};

export type FakeResult = { data: unknown; error: null | { code?: string; message: string } };
export type FakeHandler = FakeResult | ((call: FakeCall) => FakeResult);

export type FakeSupabase = {
  from(table: string): FakeBuilder;
  rpc(name: string, args?: unknown): Promise<FakeResult>;
  auth: { getUser(): Promise<{ data: { user: { id: string } | null } }> };
  calls: FakeCall[];
  rpcCalls: { name: string; args: unknown }[];
  callsTo(table: string, op?: FakeCall["op"]): FakeCall[];
  hasFilter(call: FakeCall, method: string, ...args: unknown[]): boolean;
};

const EMPTY: FakeResult = { data: [], error: null };

export const ok = (data: unknown): FakeResult => ({ data, error: null });
export const fail = (message: string, code?: string): FakeResult => ({ data: null, error: { code, message } });

/** Escolhe a resposta pela primeira regra cujo predicado casa com a consulta; sem regra, vazio. */
export function route(rules: [(call: FakeCall) => boolean, FakeResult][]): FakeHandler {
  return (call) => {
    for (const [pred, result] of rules) if (pred(call)) return result;
    return EMPTY;
  };
}

export const selects = (re: RegExp) => (call: FakeCall) => re.test(call.select ?? "");

type Owner = { resolve(call: FakeCall): FakeResult };

class FakeBuilder implements PromiseLike<FakeResult> {
  call: FakeCall;
  owner: Owner;
  constructor(owner: Owner, table: string) {
    this.owner = owner;
    this.call = { table, op: "select", select: null, payload: undefined, options: undefined, filters: [], terminal: "all" };
  }
  private setOp(op: FakeCall["op"], payload?: unknown, options?: unknown) {
    this.call.op = op;
    this.call.payload = payload;
    this.call.options = options;
    return this;
  }
  select(columns?: string) {
    this.call.select = columns ?? "*";
    return this;
  }
  insert(payload: unknown, options?: unknown) {
    return this.setOp("insert", payload, options);
  }
  update(payload: unknown) {
    return this.setOp("update", payload);
  }
  upsert(payload: unknown, options?: unknown) {
    return this.setOp("upsert", payload, options);
  }
  delete() {
    return this.setOp("delete");
  }
  private filter(method: string, args: unknown[]) {
    this.call.filters.push({ method, args });
    return this;
  }
  eq(...a: unknown[]) { return this.filter("eq", a); }
  neq(...a: unknown[]) { return this.filter("neq", a); }
  in(...a: unknown[]) { return this.filter("in", a); }
  not(...a: unknown[]) { return this.filter("not", a); }
  is(...a: unknown[]) { return this.filter("is", a); }
  lt(...a: unknown[]) { return this.filter("lt", a); }
  lte(...a: unknown[]) { return this.filter("lte", a); }
  gt(...a: unknown[]) { return this.filter("gt", a); }
  gte(...a: unknown[]) { return this.filter("gte", a); }
  like(...a: unknown[]) { return this.filter("like", a); }
  or(...a: unknown[]) { return this.filter("or", a); }
  order(...a: unknown[]) { return this.filter("order", a); }
  limit(...a: unknown[]) { return this.filter("limit", a); }
  maybeSingle() {
    this.call.terminal = "maybeSingle";
    return this;
  }
  single() {
    this.call.terminal = "single";
    return this;
  }
  then<T1 = FakeResult, T2 = never>(
    onfulfilled?: ((value: FakeResult) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): Promise<T1 | T2> {
    return Promise.resolve()
      .then(() => this.owner.resolve(this.call))
      .then(onfulfilled, onrejected);
  }
}

/**
 * `handlers`: por tabela, um resultado fixo, uma função (call) => resultado, ou uma lista consumida
 * na ordem das consultas àquela tabela (a última se repete).
 */
export function createFakeSupabase(
  handlers: Record<string, FakeHandler | FakeHandler[]> = {},
  rpcHandlers: Record<string, FakeResult> = {},
): FakeSupabase {
  const calls: FakeCall[] = [];
  const rpcCalls: { name: string; args: unknown }[] = [];
  const seen = new Map<string, number>();

  const owner: Owner = {
    resolve(call: FakeCall): FakeResult {
      calls.push(call);
      const entry = handlers[call.table];
      if (entry === undefined) return EMPTY;
      let handler: FakeHandler;
      if (Array.isArray(entry)) {
        const n = seen.get(call.table) ?? 0;
        seen.set(call.table, n + 1);
        handler = entry[Math.min(n, entry.length - 1)];
      } else {
        handler = entry;
      }
      return typeof handler === "function" ? handler(call) : handler;
    },
  };

  return {
    from: (table: string) => new FakeBuilder(owner, table),
    rpc: async (name: string, args?: unknown) => {
      rpcCalls.push({ name, args });
      return rpcHandlers[name] ?? EMPTY;
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
    calls,
    rpcCalls,
    callsTo: (table, op) => calls.filter((c) => c.table === table && (op ? c.op === op : true)),
    hasFilter: (call, method, ...args) =>
      call.filters.some((f) => f.method === method && args.every((a, i) => JSON.stringify(f.args[i]) === JSON.stringify(a))),
  };
}
