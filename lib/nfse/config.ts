// Só servidor: cifra o certificado A1 e a senha antes de irem para o banco.
import { createCipheriv, createDecipheriv, createHash, randomBytes, X509Certificate } from "node:crypto";

// shortcut: a chave deriva da service_role; se ela for trocada, o gestor precisa reenviar o certificado.
const chave = (segredo: string) => createHash("sha256").update(`nfse-config:${segredo}`).digest();

export function cifrar(dados: { pfx: string; senha: string }, segredo: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(segredo), iv);
  const corpo = Buffer.concat([c.update(JSON.stringify(dados), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString("base64");
}

export function decifrar(cifrado: string, segredo: string): { pfx: string; senha: string } {
  const b = Buffer.from(cifrado, "base64");
  const d = createDecipheriv("aes-256-gcm", chave(segredo), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
}

/** e-CNPJ traz "RAZÃO SOCIAL:CNPJ" no nome comum. */
export function dadosDoCertificado(certPem: string) {
  const x = new X509Certificate(certPem);
  const titular = x.subject.match(/^CN=(.*)$/m)?.[1] ?? "Certificado sem nome";
  return { titular, cnpj: titular.match(/:(\d{14})$/)?.[1] ?? null, validade: new Date(x.validTo) };
}
