// Regras do robô de autorização no portal do plano (etapa 2 de Autorizações) que
// não dependem de banco: formato do pedido, validação do que a recepção digita,
// transições de status e "o agente está ligado?". Puro e sem import com alias
// `@/` para rodar em `node --test --experimental-strip-types`
// (tests/portal-robot-pure.test.ts). Ver docs/portal-robot.md.

export type PortalRobotMode = "simular" | "autorizar";

export type PortalRobotStatus =
  | "na_fila"
  | "em_andamento"
  | "aguardando_confirmacao"
  | "confirmado"
  | "enviado"
  | "simulado"
  | "erro"
  | "verificar"
  | "cancelado";

/** Pedido ainda em curso: bloqueia um segundo pedido para o mesmo contato. */
export const OPEN_STATUSES: readonly PortalRobotStatus[] = ["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado"];

export const STATUS_LABEL: Record<PortalRobotStatus, string> = {
  na_fila: "Na fila do robô",
  em_andamento: "Robô preenchendo o portal",
  aguardando_confirmacao: "Aguardando sua confirmação",
  confirmado: "Confirmado — robô enviando",
  enviado: "Enviado ao plano",
  simulado: "Simulação concluída (nada enviado)",
  erro: "Não enviado",
  verificar: "Conferir no portal",
  cancelado: "Cancelado",
};

export type PortalRobotProfessional = { name: string; council: string; register: string; uf: string; cbo: string };
type PortalRobotProcedure = { code: string; description: string; quantity: number };

export type PortalRobotPayload = {
  patient_name: string | null;
  card_number: string;
  cid: string;
  reference_month: string; // YYYY-MM
  observation: string;
  professional: PortalRobotProfessional;
  procedures: PortalRobotProcedure[];
  laudo: PortalRobotAttachment;
  /** Outros arquivos anexados no mesmo pedido (pedido médico, relatório…), depois do laudo. */
  extra_attachments?: PortalRobotAttachment[];
};

/** O que a recepção preenche no formulário "Enviar pelo robô". */
export type PortalRobotRequestInput = {
  mode: PortalRobotMode;
  cardNumber: string;
  cid: string;
  referenceMonth: string;
  observation?: string;
  professional: { name: string; council: string; register: string; uf: string; cbo: string };
  procedures: { code: string; description: string; quantity: number | string }[];
  laudoFileId: string;
  /** Mais arquivos para anexar no portal, além do principal. */
  extraFileIds?: string[];
};

export type PortalRobotAttachment = { file_id: string; storage_path: string; name: string; mime_type: string };

/** Quantos anexos (contando o principal) o robô manda no mesmo pedido. */
export const MAX_ATTACHMENTS = 5;

const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
// CID-10: letra + 2 dígitos, decimal opcional (F84, F84.0, F840). O portal da IASEP usa CID-10.
const CID10 = /^[A-Z]\d{2}(\.?\d{1,2})?$/;

type NormalizedRequest = Omit<PortalRobotPayload, "patient_name" | "laudo" | "extra_attachments"> & {
  mode: PortalRobotMode;
  laudoFileId: string;
  extraFileIds: string[];
};

/** Limpa e valida o médico solicitante (formulário do robô e "Médico do paciente" em Autorizações). */
export function normalizeProfessional(
  p: Partial<PortalRobotProfessional> | null | undefined,
): { ok: true; value: PortalRobotProfessional } | { ok: false; error: string } {
  const professional: PortalRobotProfessional = {
    name: String(p?.name ?? "").trim().replace(/\s+/g, " ").toUpperCase(),
    council: String(p?.council ?? "").trim().toUpperCase() || "CRM",
    register: String(p?.register ?? "").replace(/\D/g, ""),
    uf: String(p?.uf ?? "").trim().toUpperCase().slice(0, 2),
    cbo: String(p?.cbo ?? "").replace(/\D/g, ""),
  };
  if (!professional.name || !professional.register) return { ok: false, error: "Informe o médico solicitante (nome e nº do conselho)." };
  if (professional.cbo.length !== 6) return { ok: false, error: "Informe o CBO do médico solicitante (6 dígitos, ex.: 225112)." };
  return { ok: true, value: professional };
}

/** Descrição vazia vem do nome da terapia na tabela do plano (código só com números). */
export function fillProcedureDescriptions<T extends { code: string; description: string }>(
  procedures: T[],
  names: Record<string, string>,
): T[] {
  const byDigits = new Map(Object.entries(names).map(([code, name]) => [code.replace(/\D/g, ""), name]));
  return procedures.map((p) =>
    p.description.trim() ? p : { ...p, description: byDigits.get(p.code.replace(/\D/g, "")) ?? p.description },
  );
}

/** Limpa e valida o formulário. Devolve a mensagem para a recepção quando algo falta. */
export function normalizeRequest(input: PortalRobotRequestInput): { ok: true; value: NormalizedRequest } | { ok: false; error: string } {
  const mode: PortalRobotMode = input.mode === "simular" ? "simular" : "autorizar";
  const card = String(input.cardNumber ?? "").replace(/\D/g, "");
  if (card.length < 5) return { ok: false, error: "Informe o número da carteirinha." };

  const cid = String(input.cid ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!cid) return { ok: false, error: "Informe o CID." };
  if (!CID10.test(cid)) return { ok: false, error: `CID "${cid}" fora do padrão CID-10 (ex.: F84 ou F84.0). O portal não aceita CID-11.` };

  const month = String(input.referenceMonth ?? "").trim();
  if (!MONTH.test(month)) return { ok: false, error: "Informe o mês de referência da autorização." };

  const prof = normalizeProfessional(input.professional);
  if (!prof.ok) return prof;
  const professional = prof.value;

  const procedures: PortalRobotProcedure[] = [];
  for (const item of input.procedures ?? []) {
    const code = String(item.code ?? "").replace(/\D/g, "");
    const description = String(item.description ?? "").trim();
    if (!code && !description) continue;
    const quantity = Math.trunc(Number(item.quantity));
    if (!code) return { ok: false, error: "Toda terapia precisa do código do convênio." };
    if (!Number.isFinite(quantity) || quantity < 1) return { ok: false, error: `Quantidade inválida na terapia ${code}.` };
    procedures.push({ code, description, quantity });
  }
  if (procedures.length === 0) return { ok: false, error: "Adicione pelo menos uma terapia com código e quantidade." };

  if (!input.laudoFileId) return { ok: false, error: "Escolha qual arquivo é o laudo/pedido médico a anexar." };

  return {
    ok: true,
    value: {
      mode,
      card_number: card,
      cid,
      reference_month: month,
      observation: String(input.observation ?? "").trim().slice(0, 500),
      professional,
      procedures,
      laudoFileId: input.laudoFileId,
      // Sem repetir o principal nem o mesmo arquivo duas vezes.
      extraFileIds: [...new Set((input.extraFileIds ?? []).filter((id) => id && id !== input.laudoFileId))].slice(0, MAX_ATTACHMENTS - 1),
    },
  };
}

/** Pedido feito a partir do dia 15 vale para o mês seguinte (a clínica pede no fim do mês anterior). */
export function suggestedReferenceMonth(now: Date, timeZone = "America/Sao_Paulo", turnDay = 15): string {
  const [y, m, d] = now.toLocaleDateString("en-CA", { timeZone }).split("-").map(Number);
  let year = y;
  let month = m;
  if (d >= turnDay) {
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** O agente consulta o CRM a cada poucos segundos; sem sinal há 2 min, consideramos desligado. */
export function isAgentOnline(lastSeenAt: string | null | undefined, now: Date, maxSilenceMs = 120_000): boolean {
  if (!lastSeenAt) return false;
  const seen = Date.parse(lastSeenAt);
  return Number.isFinite(seen) && now.getTime() - seen <= maxSilenceMs;
}

export type AgentOutcome = "enviado" | "simulado" | "erro" | "verificar";

/**
 * Transições que o agente pode pedir. "verificar" e "enviado" só depois de
 * confirmado (foi aí que o robô clicou em Autorizar); "simulado" e "erro" antes.
 */
/**
 * Status do pedido quando o robô chega ao resumo do portal. "Enviar ao plano" já sai confirmado
 * (a recepção decidiu ao colocar na fila); os demais esperam a confirmação na tela.
 */
export function statusAtSummary(mode: PortalRobotMode): "confirmado" | "aguardando_confirmacao" {
  return mode === "autorizar" ? "confirmado" : "aguardando_confirmacao";
}

export function canAgentFinish(current: PortalRobotStatus, outcome: AgentOutcome, mode: PortalRobotMode): boolean {
  if (outcome === "enviado" || outcome === "verificar") return current === "confirmado" && mode === "autorizar";
  if (outcome === "simulado") return mode === "simular" && (current === "em_andamento" || current === "aguardando_confirmacao");
  return current === "em_andamento" || current === "aguardando_confirmacao" || current === "cancelado";
}

/** A recepção só cancela antes da confirmação — depois disso o robô pode estar clicando em Autorizar. */
export function canCancel(current: PortalRobotStatus): boolean {
  return current === "na_fila" || current === "em_andamento" || current === "aguardando_confirmacao";
}

export function formatReferenceMonth(month: string | null | undefined): string {
  if (!month || !MONTH.test(month)) return "—";
  const names = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${names[Number(month.slice(5, 7)) - 1]}/${month.slice(0, 4)}`;
}

/** Nome do computador do robô, como aparece em Configurações → Robô do portal. */
export const AGENT_NAME_MAX = 60;

export function normalizeAgentName(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { ok: false, error: "Dê um nome ao computador (ex.: Computador da recepção)." };
  if (name.length > AGENT_NAME_MAX) return { ok: false, error: `O nome pode ter no máximo ${AGENT_NAME_MAX} caracteres.` };
  return { ok: true, value: name };
}

/**
 * Para onde vai o pedido do robô: um contato novo (etapa 2 de Autorizações) ou
 * uma guia em renovação (linha "pendente" em `authorizations`).
 */
export type PortalRobotTarget =
  | { kind: "draft"; id: string }
  | { kind: "authorization"; id: string }
  /** Pedido novo do paciente em Autorizações: as terapias saem do próprio formulário do robô. */
  | { kind: "patient"; id: string };

/** Anexos que o portal aceita, pelo nome do arquivo (documents não guarda mime). */
export function laudoMimeFromPath(path: string): string | null {
  const ext = path.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "pdf") return "application/pdf";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  return null;
}

/**
 * Planos que o robô atende e o portal de cada um. A área Autorizações
 * (app/recepcao/autorizacoes) lista os pacientes desses planos. Para um portal
 * novo: um módulo no agente (agente-robo/) e uma linha aqui.
 */
export const ROBOT_PORTALS: readonly { portal: string; insurerLabel: string; insurerPattern: RegExp }[] = [
  { portal: "conecta", insurerLabel: "IASEP", insurerPattern: /\biasep\b/i },
];

/** Portal do robô para o plano, pelo nome cadastrado; null se o robô não atende. */
export function robotPortalForInsurer(insurerName: string | null | undefined): string | null {
  const name = insurerName ?? "";
  return ROBOT_PORTALS.find((p) => p.insurerPattern.test(name))?.portal ?? null;
}

/**
 * Terapias do formulário do robô: as do último pedido do paciente, com as
 * pedidas agora (renovação ou terapia nova) por cima — a quantidade pedida vale,
 * a descrição já digitada se mantém, e terapia que não estava entra no fim.
 */
export function mergeProcedures(
  previous: readonly PortalRobotProcedure[],
  requested: readonly PortalRobotProcedure[],
): PortalRobotProcedure[] {
  const out = previous.map((p) => ({ ...p }));
  for (const r of requested) {
    const same = out.find((p) => p.code === r.code);
    if (same) same.quantity = r.quantity;
    else out.push({ ...r });
  }
  return out;
}

// ---------------------------------------------------------------- conferência da resposta do plano
//
// O agente consulta no portal (Pesquisar Guias → Detalhes) as guias que enviou e
// devolve a situação e os itens com a quantidade autorizada. Nada é gravado nas
// guias do CRM sozinho: a recepção confere e confirma (docs/portal-robot.md).

export type PlanSituation = "pendente" | "autorizada" | "parcial" | "negada" | "cancelada" | "nao_encontrada";

export type PlanCheckItem = { code: string; description: string; requested: number; authorized: number; canceled: boolean };

export type PlanCheck = {
  checkedAt: string;
  situation: PlanSituation;
  /** Texto do portal, como apareceu ("Autorizada parcialmente"). */
  portalText: string | null;
  operatorGuide: string | null;
  password: string | null;
  /** Validade da senha/autorização no portal (AAAA-MM-DD). */
  validUntil: string | null;
  authorizedOn: string | null;
  items: PlanCheckItem[];
  /** Guia TISS baixada pelo robô e guardada nos documentos do paciente (Autorização). */
  tissDocumentId?: string | null;
};

/** A resposta do plano já saiu (não há mais o que esperar no portal). */
export function isFinalSituation(s: PlanSituation): boolean {
  return s === "autorizada" || s === "parcial" || s === "negada" || s === "cancelada";
}

/** Situação do portal em texto livre → situação do CRM. */
export function classifyPlanSituation(text: string | null | undefined): PlanSituation {
  const t = String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  if (!t.trim()) return "pendente";
  if (/negad|indeferid|recusad|nao autorizad/.test(t)) return "negada";
  if (/cancelad/.test(t)) return "cancelada";
  if (/autorizad/.test(t)) return /parcial/.test(t) ? "parcial" : "autorizada";
  return "pendente"; // em análise, em auditoria, aguardando…
}

/** "03/03/2027" ou "2027-03-03" → "2027-03-03"; o resto → null. */
export function portalDate(value: unknown): string | null {
  const s = String(value ?? "").trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

/** Limpa o que o agente mandou (nunca confiar no formato). `found` falso = guia não apareceu na pesquisa. */
export function normalizePlanCheck(input: Record<string, unknown>, now: Date): PlanCheck {
  const text = (v: unknown, max = 120) => {
    const s = String(v ?? "").trim();
    return s ? s.slice(0, max) : null;
  };
  const num = (v: unknown) => {
    const n = Number(String(v ?? "").replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? Math.min(n, 999) : 0;
  };
  const rawItems = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : [];
  const items: PlanCheckItem[] = rawItems.slice(0, 30).flatMap((i) => {
    const code = String(i?.code ?? "").replace(/\D/g, "").slice(0, 12);
    if (!code) return [];
    return [{ code, description: text(i.description, 160) ?? "", requested: num(i.requested), authorized: num(i.authorized), canceled: /^s/i.test(String(i.canceled ?? "")) || i.canceled === true }];
  });
  const portalText = text(input.situation, 80);
  return {
    checkedAt: now.toISOString(),
    situation: input.found === false ? "nao_encontrada" : classifyPlanSituation(portalText),
    portalText,
    operatorGuide: text(input.operator_guide, 40),
    password: text(input.password, 40),
    validUntil: portalDate(input.valid_until),
    authorizedOn: portalDate(input.authorized_on),
    items,
  };
}

/** O que o plano deu para uma terapia do CRM (código só com números); null se ela não está na guia. */
export function planItemFor(check: PlanCheck, procedureCode: string): PlanCheckItem | null {
  const code = procedureCode.replace(/\D/g, "");
  return check.items.find((i) => i.code === code) ?? null;
}

/**
 * Rascunho salvo ("Salvar sem enviar") + terapias pedidas depois dele. As pedidas antes e
 * tiradas do rascunho continuam fora (a recepção tirou de propósito).
 */
export function withNewerRequests<T extends { code: string; description: string; quantity: number | string }>(
  saved: readonly T[],
  requested: readonly PortalRobotProcedure[],
  requestedSince: Readonly<Record<string, string>>,
  savedAt: string,
): (T | PortalRobotProcedure)[] {
  const have = new Set(saved.map((p) => String(p.code).replace(/\D/g, "")));
  const newer = requested.filter((r) => !have.has(r.code) && (requestedSince[r.code] ?? "") > savedAt);
  return [...saved, ...newer];
}

/** "2026-12" → primeiro e último dia do mês (validade pedida para a guia nova). */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

export type SentJobRef = { authorizationId: string | null; procedureCodes: string[]; requestedAt: string };

/**
 * A terapia pedida ("pendente") já foi enviada ao plano por algum pedido do robô: o feito
 * para ela ou um pedido posterior que a levou junto. Enviada não entra em pedido novo.
 */
export function pendingWasSent(row: { id: string; code: string; createdAt: string }, sentJobs: readonly SentJobRef[]): boolean {
  const code = row.code.replace(/\D/g, "");
  return sentJobs.some((j) => j.authorizationId === row.id || (j.procedureCodes.includes(code) && j.requestedAt >= row.createdAt));
}

// ---------------------------------------------------------------- registro automático da resposta

export type PendingForRegistration = { id: string; code: string; validFrom: string; validTo: string };

export type PlannedRegistration =
  | { id: string; outcome: "autorizada"; guideNumber: string; sessions: number; validFrom: string; validTo: string }
  | { id: string; outcome: "negada" };

/**
 * O que gravar em cada guia pendente a partir da resposta lida no portal. Terapia que não
 * aparece na guia, ou autorizada sem número de guia, fica de fora (a recepção registra à mão).
 * Item com 0 autorizado (ou cancelado) numa autorização parcial vira negada.
 */
export function planRegistration(pendings: readonly PendingForRegistration[], check: PlanCheck): PlannedRegistration[] {
  if (!isFinalSituation(check.situation)) return [];
  if (check.situation === "negada" || check.situation === "cancelada") return pendings.map((p) => ({ id: p.id, outcome: "negada" as const }));
  // Nº da guia atribuído pela operadora (continua o mesmo depois de autorizada). A senha é outro número: não serve.
  const guideNumber = (check.operatorGuide ?? "").trim();
  const out: PlannedRegistration[] = [];
  for (const p of pendings) {
    const item = planItemFor(check, p.code);
    if (!item) continue;
    if (item.authorized <= 0 || item.canceled) {
      out.push({ id: p.id, outcome: "negada" });
      continue;
    }
    if (!guideNumber) continue;
    const validTo = check.validUntil && check.validUntil < p.validTo ? check.validUntil : p.validTo;
    out.push({ id: p.id, outcome: "autorizada", guideNumber, sessions: item.authorized, validFrom: p.validFrom, validTo });
  }
  return out;
}

// ---------------------------------------------------------------- saúde do robô (aviso na tela)

export type RobotHealthInput = { lastSeenAt: string | null; now: Date; recentStatuses: string[]; lastError: string | null };

/** Quantos erros seguidos nos últimos pedidos acendem o aviso. */
export const ROBOT_ERROR_STREAK = 2;

/**
 * Aviso em destaque na área Autorizações: robô desligado (sem sinal há mais de 2 min) ou
 * errando em sequência nos últimos pedidos. null = tudo certo. A mensagem diz o que fazer.
 */
export function robotHealthAlert(input: RobotHealthInput): { kind: "offline" | "errors"; text: string } | null {
  if (!isAgentOnline(input.lastSeenAt, input.now)) {
    const since = input.lastSeenAt
      ? ` desde ${new Date(input.lastSeenAt).toLocaleString("pt-BR", { timeZone: "America/Belem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
      : "";
    return {
      kind: "offline",
      text: `O robô está desligado${since}. Pedidos e conferências esperam na fila: ligue o computador do robô e abra o iniciar.sh.`,
    };
  }
  let streak = 0;
  for (const s of input.recentStatuses) {
    if (s !== "erro") break;
    streak++;
  }
  if (streak >= ROBOT_ERROR_STREAK) {
    const why = input.lastError ? ` Último erro: ${input.lastError.slice(0, 140)}` : "";
    return { kind: "errors", text: `O robô errou nos últimos ${streak} pedidos.${why} Veja a tela preta do robô e o print do pedido.` };
  }
  return null;
}
