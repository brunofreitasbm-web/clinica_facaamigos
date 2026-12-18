// Aceite de pagamento recorrente por link (e-mail ou WhatsApp). Regras puras: sem banco, sem Asaas.
import { createHash, randomBytes } from "node:crypto";

export type FormaRecorrente = "pix_automatico" | "cartao_recorrente" | "assinatura";
export type SituacaoAceite = "enviado" | "aceito" | "expirado" | "cancelado";

/** Prazo do link. Curto de propósito: o aceite autoriza cobrança todo mês. */
export const PRAZO_LINK_DIAS = 7;

/** Link único e imprevisível (256 bits). O texto sai uma vez; no banco vai só o hash. */
export function novoToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function venceEm(agora: Date, dias = PRAZO_LINK_DIAS): Date {
  return new Date(agora.getTime() + dias * 86_400_000);
}

export type EstadoLink = { status: SituacaoAceite; expires_at: string };
export type SituacaoLink = "aberto" | "ja_aceito" | "expirado" | "cancelado";

/** O que a página pública mostra. Link vencido vira "expirado" mesmo que o banco ainda diga "enviado". */
export function situacaoDoLink(link: EstadoLink | null, agora: Date): SituacaoLink | "inexistente" {
  if (!link) return "inexistente";
  if (link.status === "aceito") return "ja_aceito";
  if (link.status === "cancelado") return "cancelado";
  if (link.status === "expirado" || Date.parse(link.expires_at) <= agora.getTime()) return "expirado";
  return "aberto";
}

export const NOME_FORMA: Record<FormaRecorrente, string> = {
  pix_automatico: "PIX Automático",
  cartao_recorrente: "cartão de crédito recorrente",
  assinatura: "cartão de crédito ou PIX Automático (você escolhe na próxima tela)",
};

/** Só liga quando o gestor liga E o Asaas liberou a forma (PIX Automático depende de permissão da conta). */
export function podeOferecer(forma: FormaRecorrente, cfg: { aceite_recorrente_ativo: boolean; formas_liberadas: FormaRecorrente[] }): boolean {
  return cfg.aceite_recorrente_ativo && cfg.formas_liberadas.includes(forma);
}

export type ResumoAceite = { responsavel: string; crianca: string; forma: FormaRecorrente; valor: number; diaDoMes: number };

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Texto do resumo mostrado antes de a família confirmar: valor, dia, forma e como cancelar. */
export function resumoDoAceite(r: ResumoAceite): string {
  return `Pagamento mensal de ${brl(r.valor)} por ${NOME_FORMA[r.forma]}, todo dia ${r.diaDoMes}, referente ao atendimento de ${r.crianca}. Você pode cancelar quando quiser pelo mesmo link ou falando com a clínica.`;
}
