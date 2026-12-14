// PURO (sem alias `@/`): roda em node --test. Régua de avisos de cobrança: qual aviso é devido hoje.

export type Aviso = "emitida" | "d-3" | "d+1" | "d+7_escalar";

/** Do mais leve ao mais grave. */
export const AVISOS: readonly Aviso[] = ["emitida", "d-3", "d+1", "d+7_escalar"];

type FaturaRegua = { due_date: string; status: string };

const dia = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(a, m - 1, d);
};

/** Dias de calendário de `de` até `ate` (positivo = `ate` é depois). */
export function diasEntre(de: string, ate: string): number {
  return Math.round((dia(ate) - dia(de)) / 86_400_000);
}

/**
 * Aviso a enviar agora para a fatura, ou null. Um por rodada e nunca repete:
 * vale o aviso mais grave já devido; se ele já saiu, não manda os mais leves atrasados.
 */
export function avisoDevido(fatura: FaturaRegua, hoje: string, jaEnviados: readonly string[]): Aviso | null {
  if (fatura.status === "pago" || fatura.status === "cancelado") return null;
  const dias = diasEntre(hoje, fatura.due_date); // positivo = faltam dias
  const devidos: Aviso[] = ["emitida"];
  if (dias <= 3) devidos.push("d-3");
  if (dias <= -1) devidos.push("d+1");
  if (dias <= -7) devidos.push("d+7_escalar");
  const maisGrave = devidos[devidos.length - 1];
  return jaEnviados.includes(maisGrave) ? null : maisGrave;
}

export type GrupoUrgencia = "atrasada" | "hoje" | "breve" | "futura";

/** Grupo e peso para ordenar a fila "Cobrar hoje" (menor peso = mais urgente). */
export function urgenciaDaFatura(fatura: FaturaRegua, hoje: string): { grupo: GrupoUrgencia; peso: number; dias: number } {
  const dias = diasEntre(hoje, fatura.due_date);
  if (fatura.status === "atrasado" || dias < 0) return { grupo: "atrasada", peso: Math.min(dias, -1), dias };
  if (dias === 0) return { grupo: "hoje", peso: 0, dias };
  if (dias <= 3) return { grupo: "breve", peso: dias, dias };
  return { grupo: "futura", peso: dias, dias };
}
