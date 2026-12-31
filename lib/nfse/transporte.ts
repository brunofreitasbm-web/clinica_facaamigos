// Envio ao Sistema Nacional NFS-e (mTLS com o mesmo A1 que assina). Trazido do PDV FaçaAmigos.
import { request } from "node:https";
import { gunzipSync, gzipSync } from "node:zlib";
import { montarCaBundle } from "./ca-bundle";
import { AMBIENTE, type Credencial } from "./dps";

// Leiaute 1.02: em produção ele só é aceito em /v2; na homologação, no endereço de sempre.
const { host: HOST, bases: BASES } = {
  HOMOLOGACAO: { host: "sefin.producaorestrita.nfse.gov.br", bases: ["/SefinNacional", "/API/SefinNacional"] },
  PRODUCAO: { host: "sefin.nfse.gov.br", bases: ["/v2"] },
}[AMBIENTE];
/** A nota já existe (resposta anterior se perdeu): consultar em vez de reenviar. */
export const DPS_JA_PROCESSADA = "E0014";

export interface Resposta {
  autorizada: boolean;
  chave: string | null;
  numero: string | null;
  xml: string | null;
  erro: string | null;
  codigos: string[];
}

function json(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function lerResposta(status: number, raw: string): Resposta {
  const corpo = json(raw);
  if ((status === 200 || status === 201) && typeof corpo?.nfseXmlGZipB64 === "string") {
    const xml = gunzipSync(Buffer.from(corpo.nfseXmlGZipB64, "base64")).toString("utf-8");
    const chave = typeof corpo.chaveAcesso === "string" ? corpo.chaveAcesso : null;
    return { autorizada: true, chave, numero: xml.match(/<nNFSe>(\d+)<\/nNFSe>/)?.[1] ?? null, xml, erro: null, codigos: [] };
  }
  const erros = (Array.isArray(corpo?.erros) ? corpo.erros : []) as { Codigo?: string; Descricao?: string }[];
  const erro =
    erros.map((e) => `${e.Codigo}: ${e.Descricao}`).join("; ") ||
    String(corpo?.mensagem ?? corpo?.message ?? raw).slice(0, 500) ||
    `O Sistema Nacional respondeu ${status} sem explicação.`;
  return { autorizada: false, chave: null, numero: null, xml: null, erro, codigos: erros.map((e) => e.Codigo ?? "") };
}

async function chamar(metodo: "GET" | "POST", caminho: string, c: Credencial, corpo?: string) {
  let resposta = { status: 0, raw: "" };
  for (const base of BASES) {
    resposta = await new Promise<{ status: number; raw: string }>((resolve, reject) => {
      const req = request(
        {
          host: HOST, path: base + caminho, method: metodo, cert: c.cert, key: c.chave, ca: montarCaBundle(), timeout: 30_000,
          headers: corpo ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(corpo) } : { Accept: "application/json" },
        },
        (res) => {
          const partes: Buffer[] = [];
          res.on("data", (p: Buffer) => partes.push(p));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, raw: Buffer.concat(partes).toString("utf-8") }));
        },
      );
      req.on("timeout", () => req.destroy(new Error("O Sistema Nacional demorou demais para responder.")));
      req.on("error", reject);
      req.end(corpo);
    });
    if (resposta.status !== 404) break;
  }
  return resposta;
}

export async function transmitir(xmlAssinado: string, id: string, c: Credencial): Promise<Resposta> {
  const dpsXmlGZipB64 = gzipSync(Buffer.from(xmlAssinado, "utf-8")).toString("base64");
  const envio = await chamar("POST", "/nfse", c, JSON.stringify({ dpsXmlGZipB64 }));
  const resposta = lerResposta(envio.status, envio.raw);
  if (!resposta.codigos.includes(DPS_JA_PROCESSADA)) return resposta;

  // A consulta usa o número da DPS sem o prefixo "DPS"; a forma com prefixo já foi aceita e fica de reserva.
  let chave: unknown;
  for (const numero of [id.replace(/^DPS/, ""), id]) {
    chave = json((await chamar("GET", `/dps/${numero}`, c)).raw)?.chaveAcesso;
    if (typeof chave === "string") break;
  }
  if (typeof chave !== "string") return resposta;
  const consulta = await chamar("GET", `/nfse/${chave}`, c);
  const recuperada = lerResposta(consulta.status, consulta.raw);
  return recuperada.autorizada ? { ...recuperada, chave } : resposta;
}
