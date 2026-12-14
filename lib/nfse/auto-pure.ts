// PURO (sem alias `@/`): quando a nota sai sozinha. Só fatura particular paga, tentada uma vez, paga há pouco.

export const JANELA_NOTA_AUTO_DIAS = 30;

export type FaturaNotaAuto = {
  status: string;
  plan_type: string;
  paid_at: string | null;
  nfse_auto_tentada_em: string | null;
};

export function elegivelParaNotaAuto(f: FaturaNotaAuto, agoraMs: number): boolean {
  if (f.status !== "pago" || f.plan_type !== "particular" || f.nfse_auto_tentada_em || !f.paid_at) return false;
  const paga = Date.parse(f.paid_at);
  if (Number.isNaN(paga)) return false;
  return agoraMs - paga <= JANELA_NOTA_AUTO_DIAS * 86_400_000;
}
