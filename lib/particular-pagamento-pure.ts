// PURO: forma de pagamento do pacote particular e o que ela muda na cobrança.

export const FORMAS_PAGAMENTO = ["asaas_boleto_pix", "cartao_clinica", "link_recorrente", "direto"] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];

export const FORMA_PADRAO: FormaPagamento = "asaas_boleto_pix";

type Comportamento = {
  rotulo: string;
  /** O boleto/PIX é emitido no Asaas. */
  emiteBoletoAsaas: boolean;
  /** O crédito de sessões entra quando a fatura é gerada (senão, só ao confirmar o recebimento). */
  creditaAoGerar: boolean;
  /** O supervisor confirma o recebimento na clínica. */
  precisaConfirmar: boolean;
  /** Método gravado em contract_invoices.paid_method ao confirmar. */
  metodoBaixa: "cartao_clinica" | "manual" | null;
};

const TABELA: Record<FormaPagamento, Comportamento> = {
  asaas_boleto_pix: { rotulo: "Boleto ou PIX (Asaas)", emiteBoletoAsaas: true, creditaAoGerar: true, precisaConfirmar: false, metodoBaixa: null },
  cartao_clinica: { rotulo: "Cartão na maquininha da clínica", emiteBoletoAsaas: false, creditaAoGerar: false, precisaConfirmar: true, metodoBaixa: "cartao_clinica" },
  link_recorrente: { rotulo: "Cartão recorrente por link", emiteBoletoAsaas: true, creditaAoGerar: true, precisaConfirmar: false, metodoBaixa: null },
  direto: { rotulo: "PIX ou dinheiro direto", emiteBoletoAsaas: false, creditaAoGerar: false, precisaConfirmar: true, metodoBaixa: "manual" },
};

export function ehForma(v: unknown): v is FormaPagamento {
  return typeof v === "string" && (FORMAS_PAGAMENTO as readonly string[]).includes(v);
}

export function comportamento(forma: string | null | undefined): Comportamento {
  return TABELA[ehForma(forma) ? forma : FORMA_PADRAO];
}

/** A forma só pode ser escolhida se não depender de algo ainda desligado. */
export function formaDisponivel(forma: FormaPagamento, aceiteRecorrenteAtivo: boolean): boolean {
  return forma !== "link_recorrente" || aceiteRecorrenteAtivo;
}
