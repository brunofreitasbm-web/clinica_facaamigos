import type { Supa } from "@/lib/supa";

export type Filter = { op: string; col: string; val: unknown };
export type Call = {
  index: number;
  /** Quantas chamadas anteriores tinham a mesma tabela e o mesmo select. */
  occurrence: number;
  table: string;
  select: string | null;
  head: boolean;
  filters: Filter[];
  order: { col: string; ascending: boolean }[];
  range: [number, number] | null;
  limit: number | null;
};
export type Result = { data?: unknown; count?: number | null; error?: unknown };
export type Rule = { table: string; when?: (c: Call) => boolean; result: Result | ((c: Call) => Result) };

export function filterVal(call: Call, op: string, col: string): unknown {
  return call.filters.find((f) => f.op === op && f.col === col)?.val;
}

export function hasFilter(call: Call, op: string, col: string): boolean {
  return call.filters.some((f) => f.op === op && f.col === col);
}

/** Fake mínimo e reutilizável do query builder do Supabase: registra tudo e devolve o que foi programado. */
export function createFakeSupabase(rules: Rule[]) {
  const calls: Call[] = [];

  function resolve(call: Call): Result {
    for (const rule of rules) {
      if (rule.table !== call.table) continue;
      if (rule.when && !rule.when(call)) continue;
      const r = typeof rule.result === "function" ? rule.result(call) : rule.result;
      return { data: r.data ?? null, count: r.count ?? null, error: r.error ?? null };
    }
    return { data: [], count: 0, error: null };
  }

  function builder(call: Call) {
    const b: Record<string, unknown> = {};
    b.select = (cols?: string, opts?: { head?: boolean }) => {
      call.select = cols ?? "*";
      call.head = !!opts?.head;
      call.occurrence = calls.filter((c) => c !== call && c.table === call.table && c.select === call.select).length;
      return b;
    };
    for (const op of ["eq", "neq", "in", "is", "not", "gte", "gt", "lt", "lte"]) {
      b[op] = (...args: unknown[]) => {
        if (op === "not") call.filters.push({ op: `not.${String(args[1])}`, col: String(args[0]), val: args[2] });
        else call.filters.push({ op, col: String(args[0]), val: args[1] });
        return b;
      };
    }
    b.order = (col: string, o?: { ascending?: boolean }) => {
      call.order.push({ col, ascending: o?.ascending !== false });
      return b;
    };
    b.range = (from: number, to: number) => {
      call.range = [from, to];
      return b;
    };
    b.limit = (n: number) => {
      call.limit = n;
      return b;
    };
    b.then = (ok: (v: Result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(resolve(call)).then(ok, bad);
    return b;
  }

  const client = {
    from(table: string) {
      const call: Call = { index: calls.length, occurrence: 0, table, select: null, head: false, filters: [], order: [], range: null, limit: null };
      calls.push(call);
      return builder(call);
    },
  };

  return { supabase: client as unknown as Supa, calls };
}
