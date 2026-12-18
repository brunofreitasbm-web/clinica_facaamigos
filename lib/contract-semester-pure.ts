/**
 * Contrato de plano particular semestral (deliberação de 17/12/2026): vigência
 * de 6 meses, como em academias e escolas, qualquer que seja a forma de cobrança.
 * Datas no formato AAAA-MM-DD, calculadas em UTC para não variar com o fuso.
 */
export const SEMESTER_MONTHS = 6;
/** Quantos dias antes do fim o contrato passa a pedir renovação. */
export const RENEWAL_WARNING_DAYS = 30;

const DAY_MS = 86_400_000;

function parse(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Último dia do semestre: início + 6 meses − 1 dia (ex.: 15/01 → 14/07). Dia 31 cai no fim do mês curto. */
export function semesterEnd(start: string): string | null {
  const d = parse(start);
  if (!d) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + SEMESTER_MONTHS;
  const lastDayOfTarget = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDayOfTarget)));
  return new Date(end.getTime() - DAY_MS).toISOString().slice(0, 10);
}

export type SemesterState = "vigente" | "vence_em_breve" | "vencido";

export type SemesterInfo = {
  end: string;
  /** true quando o fim vem do cálculo (contrato antigo, sem data gravada). */
  predicted: boolean;
  daysLeft: number;
  state: SemesterState;
};

/** Situação do semestre. `storedEnd` vazio usa o fim previsto a partir do início, sem gravar nada. */
export function semesterInfo(start: string, storedEnd: string | null | undefined, today: string): SemesterInfo | null {
  const end = storedEnd || semesterEnd(start);
  const endDate = end ? parse(end) : null;
  const todayDate = parse(today);
  if (!end || !endDate || !todayDate) return null;
  const daysLeft = Math.round((endDate.getTime() - todayDate.getTime()) / DAY_MS);
  const state: SemesterState = daysLeft < 0 ? "vencido" : daysLeft <= RENEWAL_WARNING_DAYS ? "vence_em_breve" : "vigente";
  return { end, predicted: !storedEnd, daysLeft, state };
}

/** Texto curto para a lista. */
export function semesterLabel(info: SemesterInfo): string {
  if (info.state === "vencido") return `Semestre venceu há ${Math.abs(info.daysLeft)} ${Math.abs(info.daysLeft) === 1 ? "dia" : "dias"}: renovar`;
  if (info.state === "vence_em_breve") return info.daysLeft === 0 ? "Semestre vence hoje: renovar" : `Semestre vence em ${info.daysLeft} ${info.daysLeft === 1 ? "dia" : "dias"}: renovar`;
  return "";
}
