// Regras puras do OTP da família e da assinatura eletrônica (sem Next/Supabase, testáveis com
// `node --test`). Os lados de servidor ficam em app/login/otp-actions.ts e
// app/assinar/[documentId]/signature-actions.ts.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Intervalo mínimo entre dois códigos pedidos para o mesmo telefone (freia SMS em massa e força bruta). */
export const OTP_MIN_INTERVAL_MS = 60 * 1000;
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 3;

/** Prefixo dos códigos guardados com hash; linhas antigas (6 dígitos em texto puro) seguem válidas até expirar. */
const HASH_PREFIX = "h1:";

/** Telefone só com dígitos, sem o DDI 55 (12 ou 13 dígitos). */
export function normalizeDigits(phone: string): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) return digits.slice(2);
  return digits;
}

/** Código de 6 dígitos de fonte criptográfica (Math.random não serve para segredo). */
export function generateOtpCode(): string {
  return String(randomInt(100000, 1000000));
}

/**
 * Chave do HMAC do OTP. Vem do servidor (nunca do banco): quem lê só a tabela family_otp_codes não
 * consegue testar os 1 milhão de códigos possíveis offline. Reaproveita a service_role para não exigir
 * variável nova; OTP_HASH_SECRET, se existir, tem prioridade.
 */
export function getOtpHashKey(): string {
  const key = process.env.OTP_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("OTP_HASH_SECRET ou SUPABASE_SERVICE_ROLE_KEY ausente: não há como proteger o OTP.");
  return key;
}

/** Valor a gravar em `family_otp_codes.code`. */
export function hashOtpCode(code: string, key: string, phoneDigits: string): string {
  return HASH_PREFIX + createHmac("sha256", key).update(`${phoneDigits}:${code}`).digest("hex");
}

/** Compara o código digitado com o gravado (com hash ou legado em texto puro), em tempo constante. */
export function otpMatches(stored: string, typed: string, key: string, phoneDigits: string): boolean {
  const expected = stored.startsWith(HASH_PREFIX) ? stored : hashOtpCode(stored, key, phoneDigits);
  const received = hashOtpCode(typed, key, phoneDigits);
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Pode emitir novo código? Falso se o último foi criado há menos de OTP_MIN_INTERVAL_MS. */
export function canIssueOtp(lastCreatedAtIso: string | null | undefined, nowMs: number): boolean {
  if (!lastCreatedAtIso) return true;
  const last = Date.parse(lastCreatedAtIso);
  if (Number.isNaN(last)) return true;
  return nowMs - last >= OTP_MIN_INTERVAL_MS;
}

/** Senha aleatória de uso único da conta de auth da família (nunca derivada de dado conhecido, nunca guardada). */
export function generateSessionPassword(): string {
  return randomBytes(32).toString("base64url");
}

export type SigningGuardian = { id: string; phone: string | null; cpf: string | null; email?: string | null };

/** Responsável do paciente cujo telefone é o que recebeu o OTP. Sem fallback por CPF: telefone é a prova. */
export function findGuardianByPhone<T extends SigningGuardian>(guardians: readonly T[], phoneDigits: string): T | null {
  if (!phoneDigits) return null;
  return guardians.find((g) => g.phone && normalizeDigits(g.phone) === phoneDigits) ?? null;
}

/** CPF informado confere com o cadastrado? Sem CPF cadastrado não há o que conferir (aceita). */
export function signerCpfMatches(registeredCpf: string | null | undefined, typedCpf: string): boolean {
  const registered = (registeredCpf ?? "").replace(/\D/g, "");
  if (!registered) return true;
  return registered === typedCpf.replace(/\D/g, "");
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "***";
  return `${user.slice(0, 2)}${"*".repeat(Math.max(user.length - 2, 3))}@${domain}`;
}

export type OtpChannel = "email" | "whatsapp";

/** Formato mínimo de e-mail (o envio real é quem confirma que existe). */
export function isValidEmail(email: string | null | undefined): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email ?? "").trim());
}

/**
 * Canal do código: 1º acesso (ainda sem login) sempre pelo WhatsApp; depois, por e-mail se houver e-mail válido
 * cadastrado. `forceWhatsApp` é o "Receber por WhatsApp" da tela (e-mail errado ou não chegou).
 */
export function pickOtpChannel(g: { firstLoginAt?: string | null; email?: string | null }, forceWhatsApp = false): OtpChannel {
  if (forceWhatsApp || !g.firstLoginAt || !isValidEmail(g.email)) return "whatsapp";
  return "email";
}
