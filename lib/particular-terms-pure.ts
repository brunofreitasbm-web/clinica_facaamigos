// Textos do atendimento particular que o bot repete em vários lugares. PURO.
// Uma fonte só: mudou a regra, muda aqui (e na FAQ do banco, migration 20261219190000).

/** Formas de pagamento que o sistema já emite para o particular (lib/particular-pagamento-pure.ts). */
export const PARTICULAR_PAYMENT_METHODS_TEXT =
  "PIX, boleto, cartão de crédito em até 3x sem juros (na maquininha da clínica) ou dinheiro na recepção";

/** Regra de duração, como o bot explica (lib/session-duration-pure.ts). */
export const SESSION_DURATION_RULE_TEXT =
  "Particular: toda sessão dura 1 hora (60 min), em qualquer terapia. Convênio (plano de saúde): vale a duração listada em cada tipo de atendimento (40 min; Psicoterapia e Psicologia 30 min). Treino ABA: bloco de 3 sessões seguidas de 40 min (2h), em turma.";
