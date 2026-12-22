import { createPosAdminClient } from "./pos-client";
import { addCalendarDays, monthRange } from "@/lib/period";
import { POS_UNIT_ID, summarizePosMonth, type PosMethod, type PosRevenueReport, type PosUnitSlug } from "./pos-units";

/**
 * Leitura ao vivo do projeto Supabase do PDV para o DRE/Fluxo de Caixa das lojas.
 * Só leitura, uma chamada por loja e mês: a soma é feita no banco do PDV
 * (`fa_mcp_faturamento`), então não há limite de linhas nem lista de ids.
 */
type PosUnitMonthlyFigures = {
  /** Receita do mês (pedidos pagos pela data de negócio), em reais. */
  receitaBruta: number;
  /** Pagamentos recebidos desses pedidos, em reais. */
  entradaCaixa: number;
  porMetodo: Record<PosMethod, number>;
  disponivel: true;
};

type PosMonthlyUnavailable = { disponivel: false; motivo: string };

/** @param competenceMonth "YYYY-MM" */
export async function getPosUnitMonthlyFigures(
  unit: PosUnitSlug,
  competenceMonth: string
): Promise<PosUnitMonthlyFigures | PosMonthlyUnavailable> {
  const supabase = createPosAdminClient();
  if (!supabase) {
    return { disponivel: false, motivo: "a conexão com o caixa das lojas não está configurada" };
  }
  const { start, end } = monthRange(competenceMonth);
  const { data, error } = await supabase.rpc("fa_mcp_faturamento", {
    p_inicio: start,
    p_fim: addCalendarDays(end, -1),
    p_units: [POS_UNIT_ID[unit]],
  });
  if (error || !data) {
    console.error("[financeiro-hub] fa_mcp_faturamento:", error?.message);
    return { disponivel: false, motivo: "não foi possível ler o caixa da loja agora. Recarregue a página" };
  }
  return { disponivel: true, ...summarizePosMonth(data as PosRevenueReport) };
}
