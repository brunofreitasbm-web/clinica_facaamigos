// Normalizadores de telefone sem dependências (testável por node --test).
// Só agrupa cópias com comportamento idêntico; variações ficam nos arquivos de origem.

/**
 * DDD + 8 dígitos, descartando o "9" extra do celular, para que
 * (11) 98888-7777 e (11) 8888-7777 sejam o mesmo número.
 */
export function normalizeBrLocalPhone(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) {
    digits = digits.slice(2);
  }
  if (digits.length === 11) {
    return digits.slice(0, 2) + digits.slice(3);
  }
  return digits;
}

/** Últimos 8 dígitos do telefone (ou todos, se houver menos de 8). */
export function lastPhoneDigits8(rawPhone: string): string {
  return rawPhone.replace(/\D/g, "").slice(-8);
}
