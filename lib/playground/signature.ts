// Validação pura da assinatura manuscrita do responsável coletada na tela do PDV.
// Sem imports com alias `@/` (testável com `node --test`).

export const GUARDIAN_SIGNATURE_PREFIX = "data:image/png;base64,";
export const MAX_GUARDIAN_SIGNATURE_CHARS = 150_000;

export function isValidGuardianSignatureDataUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value.startsWith(GUARDIAN_SIGNATURE_PREFIX)) return false;
  if (value.length <= GUARDIAN_SIGNATURE_PREFIX.length || value.length > MAX_GUARDIAN_SIGNATURE_CHARS) return false;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(GUARDIAN_SIGNATURE_PREFIX.length));
}
