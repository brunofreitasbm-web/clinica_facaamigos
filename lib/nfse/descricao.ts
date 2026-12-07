/**
 * Texto que sai impresso na nota. A nota circula fora da clínica (contador, imposto de renda, reembolso),
 * então dado de saúde da criança só entra aqui por decisão consciente.
 */
export function descricaoDoServico({ competencia }: { competencia: string; paciente: string }): string {
  // Genérico de propósito: nome do paciente e terapias ficam fora.
  return `Atendimento terapêutico - mensalidade ${competencia}.`;
}
