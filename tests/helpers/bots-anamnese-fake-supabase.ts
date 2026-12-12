// Fake pequeno do cliente Supabase para os testes de caracterização dos bots de WhatsApp
// (anamnese, acolhimento, pré-anamnese, retomada de atendente). Registra cada chamada
// (tabela, operação, filtros, payload) e devolve dados programados por `when`.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Result = { data?: any; error?: any; count?: number | null };
export type Call = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  payload?: any;
  options?: any;
  filters: { op: string; col: string; val: any }[];
  modifiers: { name: string; args: any[] }[];
  terminal: "single" | "maybeSingle" | "list";
  selected?: string;
  head?: boolean;
};
type Responder = Result | ((call: Call) => Result | undefined);
type Rule = { table: string; op: Call["op"]; resp: Responder; once: boolean };

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;

export function createFakeSupabase() {
  const calls: Call[] = [];
  const rpcCalls: { name: string; args: any }[] = [];
  const uploads: { bucket: string; path: string; options: any }[] = [];
  const rules: Rule[] = [];
  const rpcRules: { name: string; resp: any }[] = [];
  let uploadResult: Result = { error: null };

  function resolve(call: Call): Result {
    // A regra programada por último vence (permite sobrescrever os padrões de um teste).
    for (let i = rules.length - 1; i >= 0; i--) {
      const r = rules[i];
      if (r.table !== call.table || r.op !== call.op) continue;
      const out = typeof r.resp === "function" ? r.resp(call) : r.resp;
      if (out === undefined) continue;
      if (r.once) rules.splice(i, 1);
      return out;
    }
    if (call.head) return { data: null, error: null, count: 0 };
    return { data: call.terminal === "list" ? [] : null, error: null };
  }

  function builder(table: string) {
    const call: Call = { table, op: "select", filters: [], modifiers: [], terminal: "list" };
    let recorded = false;
    const record = () => {
      if (!recorded) {
        recorded = true;
        calls.push(call);
      }
    };
    const run = (): Result => {
      record();
      return resolve(call);
    };
    const b: any = {
      select(cols?: string, opts?: any) {
        if (call.op === "select") call.selected = cols;
        if (opts?.head) call.head = true;
        call.options = opts ?? call.options;
        return b;
      },
      insert(payload: any) {
        call.op = "insert";
        call.payload = payload;
        return b;
      },
      update(payload: any) {
        call.op = "update";
        call.payload = payload;
        return b;
      },
      upsert(payload: any, options?: any) {
        call.op = "upsert";
        call.payload = payload;
        call.options = options;
        return b;
      },
      delete() {
        call.op = "delete";
        return b;
      },
      single() {
        call.terminal = "single";
        return Promise.resolve(run());
      },
      maybeSingle() {
        call.terminal = "maybeSingle";
        return Promise.resolve(run());
      },
      then(resolveFn: any, rejectFn: any) {
        return Promise.resolve(run()).then(resolveFn, rejectFn);
      },
    };
    for (const name of ["eq", "neq", "in", "is", "not", "gte", "lte", "gt", "lt", "ilike", "like", "or", "contains"]) {
      b[name] = (col: string, val?: any, extra?: any) => {
        call.filters.push({ op: name, col, val: name === "not" ? [val, extra] : val });
        return b;
      };
    }
    for (const name of ["order", "limit", "range"]) {
      b[name] = (...args: any[]) => {
        call.modifiers.push({ name, args });
        return b;
      };
    }
    return b;
  }

  const client = {
    from: (table: string) => builder(table),
    rpc: (name: string, args: any) => {
      rpcCalls.push({ name, args });
      const rule = rpcRules.find((r) => r.name === name);
      const resp = rule ? (typeof rule.resp === "function" ? rule.resp(args) : rule.resp) : { data: null, error: null };
      return Promise.resolve(resp);
    },
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, _buf: any, options: any) => {
          uploads.push({ bucket, path, options });
          return Promise.resolve(uploadResult);
        },
      }),
    },
  };

  return {
    client,
    calls,
    rpcCalls,
    uploads,
    /** Programa a resposta de (tabela, operação). Função devolve `undefined` para "não é comigo". */
    when(table: string, op: Call["op"], resp: Responder, opts: { once?: boolean } = {}) {
      rules.push({ table, op, resp, once: Boolean(opts.once) });
    },
    whenRpc(name: string, resp: any) {
      rpcRules.push({ name, resp });
    },
    setUploadResult(r: Result) {
      uploadResult = r;
    },
    /** Chamadas de uma tabela/operação, em ordem. */
    of(table: string, op?: Call["op"]) {
      return calls.filter((c) => c.table === table && (!op || c.op === op));
    },
    filterVal(call: Call, col: string, op = "eq") {
      return call.filters.find((f) => f.col === col && f.op === op)?.val;
    },
    reset() {
      calls.length = 0;
      rpcCalls.length = 0;
      uploads.length = 0;
      rules.length = 0;
      rpcRules.length = 0;
      uploadResult = { error: null };
    },
  };
}

/**
 * Faz `chatbot_sessions` se comportar como uma linha por telefone: select devolve o estado atual,
 * update/upsert/insert aplicam o payload. Permite encadear várias mensagens.
 */
export function statefulSession(fake: FakeSupabase, initial: Record<string, any> | null) {
  const state: { row: Record<string, any> | null } = { row: initial ? { ...initial } : null };
  fake.when("chatbot_sessions", "select", () => ({ data: state.row, error: null }));
  fake.when("chatbot_sessions", "update", (call) => {
    if (state.row) state.row = { ...state.row, ...call.payload };
    return { data: null, error: null };
  });
  fake.when("chatbot_sessions", "upsert", (call) => {
    state.row = { ...(state.row ?? {}), ...call.payload };
    return { data: null, error: null };
  });
  fake.when("chatbot_sessions", "insert", (call) => {
    state.row = { ...call.payload };
    return { data: state.row, error: null };
  });
  return state;
}

/** Cópia fiel de `formatE164Phone`/`buildMessagePreview` de lib/twilio.ts para o mock desse módulo. */
export function twilioModuleMock() {
  return {
    formatE164Phone(rawPhone: string): string {
      const digits = rawPhone.replace(/\D/g, "");
      if (!digits) return "";
      if (digits.startsWith("55") && digits.length >= 12) return `+${digits}`;
      if (digits.length <= 11) return `+55${digits}`;
      return `+${digits}`;
    },
    buildMessagePreview(body: string | null | undefined, hasMedia = false): string {
      const trimmed = (body ?? "").replace(/\s+/g, " ").trim();
      if (!trimmed) return hasMedia ? "[mídia]" : "";
      return trimmed.length > 120 ? `${trimmed.slice(0, 120)}…` : trimmed;
    },
  };
}
