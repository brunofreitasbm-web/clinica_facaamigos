// PURO (sem alias `@/`): texto e variáveis dos avisos de cobrança por WhatsApp.
import type { Aviso } from "./regua-pure";

/** Categoria do template (lib/twilio.ts → getTwilioContentSidForCategory). */
export const CATEGORIA_AVISO: Partial<Record<Aviso, string>> = {
  emitida: "cobranca_emitida",
  "d-3": "cobranca_lembrete",
  "d+1": "cobranca_atraso",
};

export const primeiroNome = (nome: string | null | undefined) => (nome ?? "").trim().split(/\s+/)[0] || "";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export type DadosAviso = { responsavel: string | null; crianca: string | null; valor: number; vencimento: string; link: string };

/** Variáveis do template: 1 responsável, 2 criança, 3 valor, 4 vencimento (dd/mm), 5 link de pagamento. */
export function variaveisAviso(d: DadosAviso): Record<string, string> {
  return {
    "1": primeiroNome(d.responsavel) || "tudo bem",
    "2": primeiroNome(d.crianca) || "seu filho(a)",
    "3": brl(d.valor),
    "4": ddmm(d.vencimento),
    "5": d.link,
  };
}

/** Texto simples (histórico e envio dentro da janela de 24h). Corpo dos templates: docs/contexto-asaas-cobranca-particulares.md. */
export function textoAviso(tipo: Aviso, d: DadosAviso): string {
  const v = variaveisAviso(d);
  const base = `Olá, ${v["1"]}! A cobrança de ${v["2"]} no valor de ${v["3"]}`;
  if (tipo === "emitida") return `${base} vence em ${v["4"]}. Pague por PIX ou boleto: ${v["5"]}\nFaçaAmigos`;
  if (tipo === "d-3") return `${base} vence em ${v["4"]}. Para pagar por PIX ou boleto: ${v["5"]}\nFaçaAmigos`;
  return `${base} venceu em ${v["4"]}. Para pagar agora por PIX ou boleto: ${v["5"]}\nFaçaAmigos`;
}
