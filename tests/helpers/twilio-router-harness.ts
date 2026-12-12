// Harness de caracterização do roteador de entrada (lib/twilio-router.ts, handleTwilioIncomingMessage).
// Substitui o Supabase por um query builder falso que registra as chamadas e todos os bots
// (carregados por import dinâmico) por stubs programáveis que registram a ORDEM de invocação.
// Os mocks são instalados uma vez; cada teste chama `resetHarness()` e reprograma.
import { mock } from "node:test";

export type DbCall = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
  columns?: string;
  filters: Array<[string, ...unknown[]]>;
  payload?: unknown;
  options?: unknown;
  mode: "many" | "single" | "maybeSingle";
};

export type DbResult = { data?: unknown; error?: unknown };
type Handler = DbResult | ((call: DbCall) => DbResult | Promise<DbResult>);

export class FakeDb {
  calls: DbCall[] = [];
  private handlers = new Map<string, Handler>();

  on(table: string, op: DbCall["op"], handler: Handler) {
    this.handlers.set(`${table}.${op}`, handler);
    return this;
  }

  /** Faz a operação rejeitar (simula falha de rede/banco). */
  failOn(table: string, op: DbCall["op"], error: unknown = new Error(`boom ${table}.${op}`)) {
    return this.on(table, op, () => {
      throw error;
    });
  }

  callsFor(table: string, op?: DbCall["op"]) {
    return this.calls.filter((c) => c.table === table && (!op || c.op === op));
  }

  async run(call: DbCall): Promise<{ data: unknown; error: unknown }> {
    this.calls.push(call);
    const handler = this.handlers.get(`${call.table}.${call.op}`);
    if (handler === undefined) {
      return { data: call.op === "select" && call.mode === "many" ? [] : null, error: null };
    }
    const res = typeof handler === "function" ? await handler(call) : handler;
    return { data: res.data ?? null, error: res.error ?? null };
  }

  from(table: string) {
    return new FakeBuilder(this, table);
  }

  rpc(name: string, args?: unknown) {
    const call: DbCall = { table: `rpc:${name}`, op: "rpc", filters: [], payload: args, mode: "many" };
    return { then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => this.run(call).then(res, rej) };
  }
}

class FakeBuilder {
  private call: DbCall;
  private db: FakeDb;
  constructor(db: FakeDb, table: string) {
    this.db = db;
    this.call = { table, op: "select", filters: [], mode: "many" };
  }
  select(columns?: string) {
    if (this.call.op === "select") this.call.columns = columns;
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
  upsert(payload: unknown, options?: unknown) {
    this.call.op = "upsert";
    this.call.payload = payload;
    this.call.options = options;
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
  then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
    return this.db.run(this.call).then(res, rej);
  }
}
for (const f of ["eq", "neq", "ilike", "gte", "lte", "in", "is", "order", "limit", "not", "or"]) {
  (FakeBuilder.prototype as unknown as Record<string, unknown>)[f] = function (this: FakeBuilder, ...args: unknown[]) {
    (this as unknown as { call: DbCall }).call.filters.push([f, ...args]);
    return this;
  };
}

type Fn = (...args: any[]) => any;

export const BOT_NAMES = [
  "getChatbotSettings",
  "answerFixedFactWhileHumanHandling",
  "escalateConversation",
  "isWithinBusinessHoursNow",
  "processFaqBotStep",
  "sendMainMenu",
  "processWelcomeMenuStep",
  "processIntakeBotStep",
  "processEvaluationOfferStep",
  "handleColdWhatsappMedia",
  "mirrorWhatsappMediaToPatient",
  "handleResumeReply",
  "processAbsenceBotStep",
  "processPreAnamnesisStep",
  "processAnamnesisChatbotStep",
  "notifyStaffOfConversation",
] as const;
export type BotName = (typeof BOT_NAMES)[number];

function defaults(): Record<BotName, Fn> {
  return {
    getChatbotSettings: async () => ({ botEnabled: true, greetingFallback: "" }),
    answerFixedFactWhileHumanHandling: async () => null,
    escalateConversation: async () => undefined,
    isWithinBusinessHoursNow: async () => true,
    processFaqBotStep: async () => ({ handled: false }),
    sendMainMenu: async () => ({ replyMessage: "MENU_TEXT" }),
    processWelcomeMenuStep: async () => ({ handled: false }),
    processIntakeBotStep: async () => ({ handled: false }),
    processEvaluationOfferStep: async () => ({ handled: false }),
    handleColdWhatsappMedia: async () => null,
    mirrorWhatsappMediaToPatient: async () => undefined,
    handleResumeReply: async () => null,
    processAbsenceBotStep: async () => ({ handled: false }),
    processPreAnamnesisStep: async () => ({ handled: false }),
    processAnamnesisChatbotStep: async () => ({ handled: false }),
    notifyStaffOfConversation: async () => undefined,
  };
}

export const harness = {
  db: new FakeDb(),
  impl: defaults(),
  /** Bots chamados, na ordem, com os argumentos recebidos. */
  invoked: [] as Array<{ name: BotName; args: unknown[] }>,
  logs: [] as unknown[][],
};

export function resetHarness() {
  harness.db = new FakeDb();
  harness.impl = defaults();
  harness.invoked = [];
  harness.logs = [];
}

export function invokedNames(): BotName[] {
  return harness.invoked.map((i) => i.name);
}

export function argsOf(name: BotName): unknown[][] {
  return harness.invoked.filter((i) => i.name === name).map((i) => i.args);
}

function wrap(name: BotName): Fn {
  return (...args: unknown[]) => {
    harness.invoked.push({ name, args });
    return harness.impl[name](...args);
  };
}

const MODULES: Record<string, BotName[]> = {
  "@/lib/twilio-faq-bot": [
    "getChatbotSettings",
    "answerFixedFactWhileHumanHandling",
    "escalateConversation",
    "isWithinBusinessHoursNow",
    "processFaqBotStep",
  ],
  "@/lib/welcome-menu": ["sendMainMenu", "processWelcomeMenuStep"],
  "@/lib/twilio-intake-bot": ["processIntakeBotStep"],
  "@/lib/evaluation-offer": ["processEvaluationOfferStep"],
  "@/lib/whatsapp-cold-media": ["handleColdWhatsappMedia", "mirrorWhatsappMediaToPatient"],
  "@/lib/handoff-resume": ["handleResumeReply"],
  "@/lib/twilio-absence-bot": ["processAbsenceBotStep"],
  "@/lib/twilio-preanamnesis-bot": ["processPreAnamnesisStep"],
  "@/lib/twilio-anamnesis-bot": ["processAnamnesisChatbotStep"],
  "@/lib/web-push": ["notifyStaffOfConversation"],
};

export const OUT_OF_HOURS_SUFFIX = " (FORA_DO_HORARIO)";

export function installMocks() {
  mock.module("@/lib/supabase/admin", {
    namedExports: { createAdminClient: () => harness.db },
  });
  for (const [spec, names] of Object.entries(MODULES)) {
    const namedExports: Record<string, unknown> = {};
    for (const n of names) namedExports[n] = wrap(n);
    if (spec === "@/lib/twilio-faq-bot") namedExports.OUT_OF_HOURS_ESCALATION_SUFFIX = OUT_OF_HOURS_SUFFIX;
    mock.module(spec, { namedExports });
  }
}

export async function loadRouter() {
  installMocks();
  return (await import("@/lib/twilio-router")) as typeof import("@/lib/twilio-router");
}

export const NOW_ISO = "2026-11-20T15:00:00.000Z";
export const NOW_MS = Date.parse(NOW_ISO);

export type ConversationRow = {
  id: string;
  kind?: "lead" | "patient";
  patient_id?: string | null;
  is_bot_active?: boolean;
  status?: string;
  last_inbound_at?: string | null;
};

export type Scenario = {
  /** Conversa já existente para o telefone; ausente = o roteador cria uma `lead`. */
  conversation?: ConversationRow;
  /** Responsável cadastrado com este telefone (resolvePatientFromPhone). */
  guardian?: { id: string; patient_id: string; phone: string };
  /** `messages` outbound dentro da janela de boas-vindas (hasRecentOutbound). */
  recentOutbound?: boolean;
  /** Última mensagem da clínica (lastClinicOutboundAt). */
  lastOutboundAt?: string | null;
  /** Linha de chatbot_sessions do telefone. */
  session?: Record<string, unknown> | null;
};

/** Programa o FakeDb com o que o passo 0 e os leitores de sessão/mensagens precisam. */
export function arrange(s: Scenario = {}) {
  const db = harness.db;
  const conv = s.conversation ? { kind: "lead", patient_id: null, is_bot_active: true, status: "open", last_inbound_at: null, ...s.conversation } : undefined;
  db.on("guardians", "select", { data: s.guardian ? [s.guardian] : [] });
  db.on("twilio_conversations", "select", { data: conv ? [conv] : [] });
  db.on("twilio_conversations", "insert", (call) => ({
    data: { id: "conv-new", is_bot_active: true, status: "open", last_inbound_at: null, ...(call.payload as object) },
  }));
  db.on("twilio_conversations", "update", (call) => ({ data: { ...(conv ?? {}), ...(call.payload as object) } }));
  db.on("messages", "select", (call) => {
    if (call.filters.some((f) => f[0] === "gte")) return { data: s.recentOutbound ? [{ id: "m1" }] : [] };
    return { data: s.lastOutboundAt ? [{ sent_at: s.lastOutboundAt }] : [] };
  });
  db.on("chatbot_sessions", "select", { data: s.session ?? null });
  return db;
}
