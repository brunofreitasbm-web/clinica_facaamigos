// Cobrança no portal do plano pelo robô (Guia de Faturamento SP/SADT do Conecta / IASEP).
//
// Regras puras: quais guias do mês estão prontas para o robô cobrar, com quais sessões,
// profissionais e CBO, e o que falta quando não estão. O pedido vai para a mesma fila do
// robô de autorização (portal_robot_jobs), marcado com BILLING_PORTAL; o agente 1.6.0+
// faz os 6 passos do portal e salva a cobrança. Sem imports com "@/" (testes rodam direto).

/** Marca do pedido de cobrança em portal_robot_jobs.portal (os de autorização são "conecta_iasep"). */
export const BILLING_PORTAL = "conecta_iasep_cobranca";
/** Primeira versão do agente que sabe fazer a cobrança; os mais antigos se atualizam antes. */
export const BILLING_MIN_AGENT_VERSION = "1.6.9";
/**
 * Só o robô marcado para a cobrança (FAZ_COBRANCA=1 no .env dele) pega pedido de cobrança: ele manda
 * a versão com este final ("1.6.5+cobranca"). Os outros só pegam autorizações.
 */
export const BILLING_AGENT_SUFFIX = "+cobranca";
export const isBillingAgentVersion = (version: string | null | undefined): boolean => String(version ?? "").includes(BILLING_AGENT_SUFFIX);

export type BillingJobStatus =
  | "na_fila"
  | "em_andamento"
  | "aguardando_confirmacao"
  | "confirmado"
  | "enviado"
  | "simulado"
  | "erro"
  | "verificar"
  | "cancelado";

const OPEN: ReadonlySet<string> = new Set(["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado"]);

export type BillingAuthorizationRow = {
  id: string;
  guideNumber: string | null;
  password: string | null;
  procedureCode: string;
  patientId: string;
  patientName: string;
  cardNumber: string | null;
};

export type BillingSessionRow = {
  appointmentId: string;
  authorizationId: string;
  startsAt: string; // ISO
  therapistId: string;
  discipline: string | null;
};

export type BillingTherapistRow = {
  id: string;
  name: string;
  cpf: string | null;
  councilType: string | null;
  councilNumber: string | null;
  councilUf: string | null;
  discipline: string | null;
};

export type BillingJobRow = {
  id: string;
  authorizationId: string;
  /** Pedido pelo número digitado (guia impressa): cobra o que o portal trouxe, sem lista de sessões. */
  manual?: boolean;
  status: BillingJobStatus;
  mode: "simular" | "autorizar";
  appointmentIds: string[];
  requestedAt: string;
  finishedAt: string | null;
  error: string | null;
  billingGuideNumber: string | null;
  portalId: string | null;
  message: string | null;
};

export type BillingProfessional = {
  key: string;
  name: string;
  cpf: string;
  council: string;
  register: string;
  uf: string;
  cbo: string;
  /** Terapia que este supervisor assina no portal (cobrança pelo número da guia). */
  therapy?: string;
};

export type BillingSession = { appointment_id: string; date: string; professional: string };

/** O que o agente recebe para cobrar uma guia (foto do momento do pedido). */
export type BillingPayload = {
  kind: "cobranca";
  /** Pelo número digitado: o robô cobra todas as sessões executadas que o portal trouxer, com um profissional. */
  manual?: boolean;
  typed_number?: string;
  /** Null quando a guia não está no CRM (o robô lê o beneficiário no portal). */
  patient_name: string | null;
  card_number: string;
  /** Nº da guia do prestador na solicitação (o que o robô de autorização leu), quando o CRM sabe. */
  provider_guide: string | null;
  /** Nº da guia da operadora (o registrado na guia autorizada) e a senha: outras formas de achar a guia. */
  operator_guide: string | null;
  password: string | null;
  sessions: BillingSession[];
  professionals: BillingProfessional[];
};

export type BillingGuideState =
  | { kind: "pronta" }
  | { kind: "bloqueada"; text: string }
  | { kind: "no_robo"; text: string }
  | { kind: "cobrada"; billingGuideNumber: string | null; portalId: string | null; at: string | null }
  | { kind: "conferir"; text: string };

export type BillingGuide = {
  authorizationId: string;
  patientName: string;
  guideNumber: string | null;
  sessions: { appointmentId: string; date: string; professional: string }[];
  professionals: BillingProfessional[];
  state: BillingGuideState;
  /** Último resultado do robô para mostrar ao lado (simulação, erro). */
  lastJob: BillingJobRow | null;
  payload: BillingPayload | null;
};

export const digits = (v: string | null | undefined): string => String(v ?? "").replace(/\D/g, "");

/** "2026-11-25T13:00:00Z" → "25/11/2026" no fuso da clínica (Belém, UTC-3, sem horário de verão). */
export function clinicDate(iso: string): string {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

/** Fim (exclusivo) do mês "YYYY-MM" no fuso da clínica, em ISO UTC. */
export function monthEndIso(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1, 3, 0, 0)).toISOString();
}

/** Mês que a tela abre: até o dia 10, o mês anterior (fechamento atrasado); depois, o atual. */
export function defaultBillingMonth(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  if (d > 10) return `${y}-${String(m).padStart(2, "0")}`;
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Conselho escrito no cadastro ("CRP 06/123456", "Crefono", "CRFa") → sigla que o portal usa. */
export function councilAcronym(councilType: string | null | undefined): string {
  const t = (councilType ?? "").toUpperCase();
  if (/\bCRP\b/.test(t)) return "CRP";
  if (/CREFONO|\bCRFA\b/.test(t)) return "CREFONO";
  if (/CREFITO/.test(t)) return "CREFITO";
  if (/\bCRN\b/.test(t)) return "CRN";
  if (/\bCRM\b/.test(t)) return "CRM";
  if (/\bCREF\b/.test(t)) return "CREF";
  return t.split(/[\s\d/-]/)[0] ?? "";
}

/** Número do registro: o campo próprio ou os dígitos escritos junto do conselho ("CRP 06/123456" → 123456). */
export function registerNumber(councilNumber: string | null | undefined, councilType: string | null | undefined): string {
  // "10/12345" = região/número: vale o que vem depois da barra.
  const afterSlash = (v: string | null | undefined) => digits(String(v ?? "").split("/").pop());
  const own = afterSlash(councilNumber);
  if (own) return own;
  const parts = (councilType ?? "").match(/\d[\d.]*(?:\/[\d.]+)?/g) ?? [];
  return parts.length ? afterSlash(parts[parts.length - 1]) : "";
}

/**
 * CBO de quem atendeu: pelo conselho e, no CREFITO, pela terapia (TO ou fisioterapia).
 * Sem conselho reconhecido, pela terapia da sessão. Null quando não dá para saber.
 */
export function cboFor(councilType: string | null | undefined, discipline: string | null | undefined): string | null {
  const council = councilAcronym(councilType);
  const d = (discipline ?? "").toLowerCase();
  const isTo = d === "to" || d.includes("ocupacional");
  if (council === "CRP") return "251510";
  if (council === "CREFONO") return "223810";
  if (council === "CRN") return "223710";
  if (council === "CREFITO") return isTo ? "223905" : "223605";
  if (/psico|aba|denver|esdm/.test(d)) return "251510";
  if (d.startsWith("fono")) return "223810";
  if (isTo) return "223905";
  if (d.startsWith("fisio")) return "223605";
  if (d.startsWith("nutri")) return "223710";
  return null;
}

/** Profissional do portal a partir do cadastro; o primeiro problema impede a cobrança. */
export function billingProfessional(
  t: BillingTherapistRow,
  discipline: string | null,
): { ok: true; professional: BillingProfessional } | { ok: false; error: string } {
  const first = t.name.split(" ")[0] || t.name;
  const cpf = digits(t.cpf);
  if (cpf.length !== 11) return { ok: false, error: `Falta o CPF de ${first}: completar o cadastro do profissional` };
  const register = registerNumber(t.councilNumber, t.councilType);
  if (!register) return { ok: false, error: `Falta o número do conselho de ${first}: completar o cadastro do profissional` };
  const cbo = cboFor(t.councilType, discipline ?? t.discipline);
  if (!cbo) return { ok: false, error: `Sem CBO para ${first}: informar o conselho no cadastro do profissional` };
  return {
    ok: true,
    professional: {
      key: t.id,
      name: t.name.trim(),
      cpf,
      council: councilAcronym(t.councilType),
      register,
      uf: (t.councilUf ?? "").trim().toUpperCase() || "PA",
      cbo,
    },
  };
}

function lastBy<T>(rows: readonly T[], at: (r: T) => string): T | null {
  return rows.reduce<T | null>((best, r) => (best === null || at(r) > at(best) ? r : best), null);
}

/**
 * Guias do mês para a tela de cobrança. Entram as sessões realizadas até o fim do mês
 * que ainda não foram cobradas (nem estão num pedido de cobrança que pode ter salvado).
 * Guia sem sessão pendente e sem cobrança no mês não aparece.
 */
export function buildBillingGuides(input: {
  month: string;
  authorizations: readonly BillingAuthorizationRow[];
  sessions: readonly BillingSessionRow[];
  therapists: readonly BillingTherapistRow[];
  jobs: readonly BillingJobRow[];
  /** Nº da guia do prestador por nº da guia da operadora (pedidos feitos pelo robô). */
  providerGuides: Readonly<Record<string, string>>;
}): BillingGuide[] {
  const end = monthEndIso(input.month);
  const therapists = new Map(input.therapists.map((t) => [t.id, t]));
  const out: BillingGuide[] = [];

  for (const auth of input.authorizations) {
    const jobs = input.jobs.filter((j) => j.authorizationId === auth.id);
    // Cobrança salva (ou que pode ter salvado): as sessões dela não entram de novo. A manual (pelo
    // número digitado) levou tudo o que estava executado no portal até o pedido.
    const saved = jobs.filter((j) => j.mode === "autorizar" && (j.status === "enviado" || j.status === "verificar"));
    const billed = new Set(saved.flatMap((j) => j.appointmentIds));
    const manualUntil = saved.filter((j) => j.manual).reduce((max, j) => (j.requestedAt > max ? j.requestedAt : max), "");
    const sessions = input.sessions
      .filter((s) => s.authorizationId === auth.id && s.startsAt < end && !billed.has(s.appointmentId) && !(manualUntil && s.startsAt <= manualUntil))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const open = jobs.find((j) => OPEN.has(j.status)) ?? null;
    const lastJob = lastBy(jobs, (j) => j.requestedAt);
    const monthStart = `${input.month}-01`;
    const billedThisMonth = jobs.filter(
      (j) => j.mode === "autorizar" && (j.status === "enviado" || j.status === "verificar") && (j.finishedAt ?? j.requestedAt) >= monthStart,
    );
    if (sessions.length === 0 && !open && billedThisMonth.length === 0) continue;

    const professionals = new Map<string, BillingProfessional>();
    const problems: string[] = [];
    for (const s of sessions) {
      if (professionals.has(s.therapistId)) continue;
      const t = therapists.get(s.therapistId);
      if (!t) {
        problems.push("Sessão sem terapeuta no cadastro: corrigir a sessão na agenda");
        continue;
      }
      const p = billingProfessional(t, s.discipline);
      if (p.ok) professionals.set(s.therapistId, p.professional);
      else problems.push(p.error);
    }
    const rows = sessions.map((s) => ({ appointmentId: s.appointmentId, date: clinicDate(s.startsAt), professional: s.therapistId }));
    const operator = digits(auth.guideNumber) || null;
    const provider = (operator && input.providerGuides[operator]) || null;

    let state: BillingGuideState;
    const verificar = lastJob && lastJob.mode === "autorizar" && lastJob.status === "verificar" ? lastJob : null;
    if (open) {
      state = { kind: "no_robo", text: open.status === "na_fila" ? "Na fila do robô" : "Robô cobrando no portal" };
    } else if (verificar && sessions.length === 0) {
      state = { kind: "conferir", text: "O robô clicou em Salvar mas não leu a resposta: conferir a cobrança no portal" };
    } else if (sessions.length === 0) {
      const done = lastBy(billedThisMonth, (j) => j.finishedAt ?? j.requestedAt);
      state = { kind: "cobrada", billingGuideNumber: done?.billingGuideNumber ?? null, portalId: done?.portalId ?? null, at: done?.finishedAt ?? null };
    } else if (!operator && !provider && !digits(auth.password)) {
      state = { kind: "bloqueada", text: "Guia sem número: registrar o número da guia autorizada" };
    } else if (!digits(auth.cardNumber)) {
      state = { kind: "bloqueada", text: "Paciente sem carteirinha: cadastrar a carteirinha na ficha" };
    } else if (problems.length > 0) {
      state = { kind: "bloqueada", text: problems[0] };
    } else {
      state = { kind: "pronta" };
    }

    const payload: BillingPayload | null =
      state.kind === "pronta"
        ? {
            kind: "cobranca",
            patient_name: auth.patientName,
            card_number: digits(auth.cardNumber),
            provider_guide: provider,
            operator_guide: operator,
            password: digits(auth.password) || null,
            sessions: rows.map((r) => ({ appointment_id: r.appointmentId, date: r.date, professional: r.professional })),
            professionals: [...professionals.values()],
          }
        : null;

    out.push({
      authorizationId: auth.id,
      patientName: auth.patientName,
      guideNumber: provider ?? operator,
      sessions: rows,
      professionals: [...professionals.values()],
      state,
      lastJob,
      payload,
    });
  }

  const order: Record<BillingGuideState["kind"], number> = { pronta: 0, bloqueada: 1, conferir: 2, no_robo: 3, cobrada: 4 };
  return out.sort((a, b) => order[a.state.kind] - order[b.state.kind] || a.patientName.localeCompare(b.patientName, "pt-BR"));
}

/** Versão "1.10.0" > "1.9.2". */
export function versionAtLeast(version: string | null | undefined, min: string): boolean {
  const parse = (v: string) => v.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const a = parse(String(version ?? "0"));
  const b = parse(min);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
}

/** Números de guia digitados (um por linha, ou separados por espaço, vírgula ou ponto e vírgula). */
export function parseGuideNumbers(text: string): string[] {
  const out: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const n = digits(token);
    if (n.length >= 4 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Pedido pelo número digitado: um profissional para todas as sessões que o portal trouxer. */
export function manualBillingPayload(input: {
  typedNumber: string;
  /** Null: guia que ainda não está no CRM; o robô procura só pelo número digitado. */
  authorization: BillingAuthorizationRow | null;
  providerGuide: string | null;
  professional: BillingProfessional;
}): BillingPayload {
  const a = input.authorization;
  return {
    kind: "cobranca",
    manual: true,
    typed_number: input.typedNumber,
    patient_name: a?.patientName ?? null,
    card_number: digits(a?.cardNumber),
    provider_guide: input.providerGuide,
    operator_guide: digits(a?.guideNumber) || null,
    password: digits(a?.password) || null,
    sessions: [],
    professionals: [input.professional],
  };
}

/** Terapias da lista do profissional digitado (o CBO sai daqui quando o conselho não basta). */
export const BILLING_THERAPIES = [
  { value: "psicologia", label: "Psicologia" },
  { value: "fonoaudiologia", label: "Fonoaudiologia" },
  { value: "terapia_ocupacional", label: "Terapia ocupacional" },
  { value: "fisioterapia", label: "Fisioterapia" },
  { value: "nutricao", label: "Nutrição" },
] as const;

export type TypedProfessional = { name: string; council: string; cpf: string; therapy: string };

/** Terapia pelo conselho, para já vir escolhida ("CRP" → psicologia). */
export function therapyForCouncil(council: string): string {
  const c = councilAcronym(council);
  if (c === "CRP") return "psicologia";
  if (c === "CREFONO") return "fonoaudiologia";
  if (c === "CRN") return "nutricao";
  return "";
}

/**
 * Profissional digitado na tela (como está na planilha): "CREFONO-PA 1234567" dá conselho,
 * UF e registro; o CPF vai como está; a terapia decide o CBO quando o conselho não basta.
 */
export function typedBillingProfessional(t: TypedProfessional): ReturnType<typeof billingProfessional> {
  const uf = (t.council.toUpperCase().match(/-\s*([A-Z]{2})\b/) ?? [])[1] ?? null;
  return billingProfessional(
    { id: `digitado:${digits(t.cpf)}`, name: t.name.split(/\s+/).filter(Boolean).join(" "), cpf: t.cpf, councilType: t.council, councilNumber: null, councilUf: uf, discipline: t.therapy || null },
    t.therapy || null,
  );
}

/** Terapia de um procedimento pelo nome que o portal mostra ("PSICOTERAPIA (SESSÃO) - CLÍNICO" → psicologia). */
export function therapyOfProcedure(text: string | null | undefined): string {
  const t = (text ?? "").toUpperCase();
  // Psicomotricidade é da fisioterapia (CBO 223605), não da psicologia.
  if (/PSICOMOTRIC/.test(t)) return "fisioterapia";
  if (/PSICO|NEUROPSICO|ABA\b|COMPORTAMENT/.test(t)) return "psicologia";
  if (/FONO/.test(t)) return "fonoaudiologia";
  if (/OCUPACIONAL|\bT\.?O\.?\b/.test(t)) return "terapia_ocupacional";
  if (/FISIO/.test(t)) return "fisioterapia";
  if (/NUTRI/.test(t)) return "nutricao";
  return "";
}

/** Quem assina uma terapia: do cadastro do CRM (id) ou digitado como na planilha. */
export type BillingSigner = { therapy: string; crmId?: string | null; typed?: TypedProfessional | null };

export function therapyLabel(value: string): string {
  return BILLING_THERAPIES.find((t) => t.value === value)?.label ?? value;
}
