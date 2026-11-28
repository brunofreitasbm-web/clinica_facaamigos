// lib/financial-guardian.ts
// Escolha do responsável principal: o financeiro, ou o primeiro da lista.
// Sem dependências, para valer igual no servidor, nas telas e nos testes.

export function pickFinancialOrFirst<T extends { is_financial?: boolean | null }>(
  guardians: readonly T[] | null | undefined,
): T | undefined {
  const list = guardians ?? [];
  return list.find((g) => g.is_financial) ?? list[0];
}
