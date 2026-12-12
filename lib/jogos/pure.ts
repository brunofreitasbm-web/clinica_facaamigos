// Lógica pura da integração com a plataforma de jogos (contrato:
// interativa/docs/integracao-contrato.md). Sem acesso a banco nem a rede, para
// ser testável. Nada aqui grava ou devolve CPF.

/** Só dígitos; devolve os 11 dígitos ou null se não for um CPF de 11 dígitos. */
export function normalizeCpf(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\D/g, "");
  return digits.length === 11 ? digits : null;
}

/** Data AAAA-MM-DD existente no calendário (rejeita 2019-02-31). */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export type LookupInput = { cpf: string; nascimento: string };

export function parseLookupBody(body: unknown): { ok: true; value: LookupInput } | { ok: false } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false };
  const b = body as Record<string, unknown>;
  const cpf = normalizeCpf(b.cpfResponsavel);
  if (!cpf || !isValidIsoDate(b.nascimento)) return { ok: false };
  return { ok: true, value: { cpf, nascimento: b.nascimento } };
}

export type RegistroInput = {
  participanteId: string;
  jogo: string;
  jogoNome: string;
  nivel: number | null;
  pontos: number;
  duracaoS: number | null;
  jogadas: number | null;
  jogadoEm: string; // ISO normalizado (UTC)
  aplicadoPorNome: string | null;
  idempotencia: string;
};

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** Valida o corpo do registro conforme o contrato. Faixas: pontos 0..100000, nivel 0..2, jogadas >= 1, duracaoS 0..14400. */
export function parseRegistroBody(body: unknown): { ok: true; value: RegistroInput } | { ok: false; motivo: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, motivo: "corpo" };
  const b = body as Record<string, unknown>;

  if (!isUuid(b.participanteId)) return { ok: false, motivo: "participanteId" };
  if (!isUuid(b.idempotencia)) return { ok: false, motivo: "idempotencia" };

  const jogo = typeof b.jogo === "string" ? b.jogo.trim() : "";
  if (!jogo || jogo.length > 80) return { ok: false, motivo: "jogo" };
  const jogoNome = typeof b.jogoNome === "string" ? b.jogoNome.trim() : "";
  if (!jogoNome || jogoNome.length > 120) return { ok: false, motivo: "jogoNome" };

  if (!isInt(b.pontos) || b.pontos < 0 || b.pontos > 100000) return { ok: false, motivo: "pontos" };

  let nivel: number | null = null;
  if (b.nivel !== undefined && b.nivel !== null) {
    if (!isInt(b.nivel) || b.nivel < 0 || b.nivel > 2) return { ok: false, motivo: "nivel" };
    nivel = b.nivel;
  }
  let duracaoS: number | null = null;
  if (b.duracaoS !== undefined && b.duracaoS !== null) {
    if (!isInt(b.duracaoS) || b.duracaoS < 0 || b.duracaoS > 14400) return { ok: false, motivo: "duracaoS" };
    duracaoS = b.duracaoS;
  }
  let jogadas: number | null = null;
  if (b.jogadas !== undefined && b.jogadas !== null) {
    if (!isInt(b.jogadas) || b.jogadas < 1) return { ok: false, motivo: "jogadas" };
    jogadas = b.jogadas;
  }

  if (typeof b.jogadoEm !== "string") return { ok: false, motivo: "jogadoEm" };
  const when = new Date(b.jogadoEm);
  if (Number.isNaN(when.getTime())) return { ok: false, motivo: "jogadoEm" };

  let aplicadoPorNome: string | null = null;
  if (b.aplicadoPorNome !== undefined && b.aplicadoPorNome !== null) {
    if (typeof b.aplicadoPorNome !== "string") return { ok: false, motivo: "aplicadoPorNome" };
    const nome = b.aplicadoPorNome.trim().slice(0, 120);
    aplicadoPorNome = nome || null;
  }
  if (b.origem !== undefined && b.origem !== null && (typeof b.origem !== "string" || b.origem.length > 40)) {
    return { ok: false, motivo: "origem" };
  }

  return {
    ok: true,
    value: {
      participanteId: b.participanteId,
      jogo,
      jogoNome,
      nivel,
      pontos: b.pontos,
      duracaoS,
      jogadas,
      jogadoEm: when.toISOString(),
      aplicadoPorNome,
      idempotencia: b.idempotencia,
    },
  };
}

/** Iniciais ("Lucas Souza Lima" -> "L.L."): primeira e última palavra do nome. */
export function initialsOf(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((p) => /\p{L}/u.test(p));
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0]!.toUpperCase();
  if (parts.length === 1) return `${first}.`;
  const last = Array.from(parts[parts.length - 1])[0]!.toUpperCase();
  return `${first}.${last}.`;
}

/** Idade em anos completos. `birthIso` = AAAA-MM-DD. */
export function ageInYears(birthIso: string, now: Date): number {
  const [y, m, d] = birthIso.split("-").map(Number);
  let age = now.getUTCFullYear() - y;
  const beforeBirthday = now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return Math.max(0, age);
}

export type LookupPatient = { id: string; full_name: string; birth_date: string; cpf: string | null };
export type LookupGuardian = { patient_id: string; cpf: string | null };
export type Candidato = { id: string; iniciais: string; idade: number };

/**
 * Candidatos cujo CPF (do responsável OU do próprio participante, útil para adultos)
 * bate com o informado, ignorando máscara dos dois lados. Os pacientes já vêm
 * filtrados pela data de nascimento. Devolve só id, iniciais e idade.
 */
export function matchCandidatos(
  cpf: string,
  patients: LookupPatient[],
  guardians: LookupGuardian[],
  now: Date,
): Candidato[] {
  const guardianMatch = new Set(
    guardians.filter((g) => normalizeCpf(g.cpf) === cpf).map((g) => g.patient_id),
  );
  return patients
    .filter((p) => guardianMatch.has(p.id) || normalizeCpf(p.cpf) === cpf)
    .map((p) => ({ id: p.id, iniciais: initialsOf(p.full_name), idade: ageInYears(p.birth_date, now) }));
}

export type GameRecordRow = {
  id: string;
  game_key: string;
  game_name_snapshot: string;
  level: number | null;
  played_at: string;
  score: number;
  duration_s: number | null;
  plays: number | null;
};

export type GameSeries = {
  gameKey: string;
  gameName: string;
  points: { playedAt: string; score: number }[];
  total: number;
  best: number;
};

/** Agrupa por jogo (ordem: jogo mais recente primeiro), pontos em ordem cronológica. */
export function buildGameSeries(records: GameRecordRow[]): GameSeries[] {
  const byGame = new Map<string, GameRecordRow[]>();
  for (const r of records) {
    const list = byGame.get(r.game_key);
    if (list) list.push(r);
    else byGame.set(r.game_key, [r]);
  }
  const series: GameSeries[] = [];
  for (const [gameKey, rows] of byGame) {
    const sorted = [...rows].sort((a, b) => new Date(a.played_at).getTime() - new Date(b.played_at).getTime());
    series.push({
      gameKey,
      gameName: sorted[sorted.length - 1]!.game_name_snapshot,
      points: sorted.map((r) => ({ playedAt: r.played_at, score: r.score })),
      total: sorted.length,
      best: Math.max(...sorted.map((r) => r.score)),
    });
  }
  series.sort(
    (a, b) =>
      new Date(b.points[b.points.length - 1]!.playedAt).getTime() -
      new Date(a.points[a.points.length - 1]!.playedAt).getTime(),
  );
  return series;
}

/** Coordenadas SVG da linha de pontos (x por ordem cronológica, y proporcional ao maior valor). */
export function chartCoords(
  points: { score: number }[],
  width: number,
  height: number,
  pad = 8,
): { x: number; y: number }[] {
  if (points.length === 0) return [];
  const max = Math.max(1, ...points.map((p) => p.score));
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  return points.map((p, i) => ({
    x: points.length === 1 ? width / 2 : pad + (innerW * i) / (points.length - 1),
    y: pad + innerH - (innerH * p.score) / max,
  }));
}
