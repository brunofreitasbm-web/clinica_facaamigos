// lib/pii-mask.ts
//
// Máscaras de dado pessoal só para EXIBIÇÃO (LGPD). Sem dependências de Node/Next: usável no cliente
// e nas Server Actions públicas. Nunca devolver o valor completo em rota sem sessão.

/** CPF só para exibição: `***.456.789-**`. Sem 11 dígitos não há o que mostrar. */
export function maskCpf(cpf: string | null | undefined): string {
  const d = String(cpf ?? "").replace(/\D/g, "");
  if (d.length !== 11) return "***.***.***-**";
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

/** Telefone só para exibição: `(11) *****-8888` (aceita DDI 55). */
export function maskPhone(phone: string | null | undefined): string {
  let d = String(phone ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length < 10) return "(**) *****-****";
  return `(${d.slice(0, 2)}) *****-${d.slice(-4)}`;
}

/**
 * Nome só para exibição pública: primeiro nome completo e iniciais dos demais (`Gabriel S. S.`).
 * Ligações como "da/de/dos" são ignoradas.
 */
export function maskPersonName(name: string | null | undefined): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const skip = new Set(["da", "de", "do", "das", "dos", "e"]);
  const rest = parts.slice(1).filter((p) => !skip.has(p.toLowerCase()));
  return [parts[0], ...rest.map((p) => `${p[0].toUpperCase()}.`)].join(" ");
}

/**
 * Código de validação mostrado ao responsável e gravado no comprovante. Deriva do hash de integridade:
 * NUNCA do OTP digitado (o OTP é segredo de uso único e não deve ser gravado nem exibido).
 */
export function signatureValidationCode(documentHash: string): string {
  return `FA-${String(documentHash).slice(0, 12).toUpperCase()}`;
}
