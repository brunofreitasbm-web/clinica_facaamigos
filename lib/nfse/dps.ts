// DPS (Modelo Nacional de NFS-e, leiaute 1.02 da NT 009): XML, certificado A1 e assinatura. Trazido do PDV FaçaAmigos
// (packages/fiscal) e ajustado para a clínica: serviço de saúde (grupo 04), sem o grupo de evento.
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { create } from "xmlbuilder2";
import { formatarDataFiscal, formatarDataHoraFiscal } from "./data-hora";
import { sanitizarTextoFiscal } from "./texto";

/**
 * Único interruptor do ambiente (tpAmb, endereço da Receita, nota gravada em nfse_docs e textos da tela).
 * PRODUCAO = nota com valor fiscal. É código, não variável, de propósito: a troca passa por revisão.
 */
export const AMBIENTE = "HOMOLOGACAO" as "HOMOLOGACAO" | "PRODUCAO";
const C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";

export interface DadosDps {
  emitidaEm: Date;
  competencia: Date;
  numero: number;
  cnpjPrestador: string;
  /** Código IBGE do município da clínica, 7 dígitos. */
  municipio: string;
  serie: string;
  tomador: { cpf: string; nome: string };
  /** Código de tributação nacional, 6 dígitos (quem informa é o contador). */
  codigoServico: string;
  /** Código de tributação municipal, 3 dígitos. */
  codigoMunicipal?: string | null;
  /** Nomenclatura Brasileira de Serviços, 9 dígitos. */
  codigoNbs?: string | null;
  /** 1 = não optante do Simples; 3 = ME/EPP optante. */
  opcaoSimples: "1" | "3";
  /** % aproximado de tributos do Simples. Obrigatório para ME/EPP (E0712). */
  aliquotaSimples: number | null;
  descricao: string;
  valor: number;
}

export interface Credencial { cert: string; chave: string }

const digitos = (s: string) => s.replace(/\D/g, "");

export function montarDps(d: DadosDps): { xml: string; id: string } {
  const cnpj = digitos(d.cnpjPrestador).padStart(14, "0");
  const id = `DPS${d.municipio}2${cnpj}${d.serie.padStart(5, "0")}${String(d.numero).padStart(15, "0")}`;
  const xml = create({ version: "1.0", encoding: "UTF-8" }, {
    DPS: {
      "@xmlns": "http://www.sped.fazenda.gov.br/nfse",
      "@versao": "1.02",
      infDPS: {
        "@Id": id,
        tpAmb: AMBIENTE === "PRODUCAO" ? "1" : "2",
        dhEmi: formatarDataHoraFiscal(d.emitidaEm),
        verAplic: "facaamigos-clinica-1.0",
        serie: d.serie,
        nDPS: String(d.numero),
        dCompet: formatarDataFiscal(d.competencia),
        tpEmit: "1",
        finNFSe: "0",
        cLocEmi: d.municipio,
        prest: { CNPJ: cnpj, regTrib: { opSimpNac: d.opcaoSimples, ...(d.opcaoSimples === "3" ? { regApTribSN: "1" } : {}), regEspTrib: "0" } },
        toma: { CPF: digitos(d.tomador.cpf), xNome: sanitizarTextoFiscal(d.tomador.nome, 300) },
        indDest: "0", // quem recebe o serviço é o próprio tomador
        serv: {
          locPrest: { cLocPrestacao: d.municipio },
          // A ordem é a do esquema 1.02: xDescServ fecha o grupo.
          cServ: {
            cTribNac: d.codigoServico,
            ...(d.codigoMunicipal ? { cTribMun: d.codigoMunicipal } : {}),
            ...(d.codigoNbs ? { cNBS: d.codigoNbs } : {}),
            xDescServ: sanitizarTextoFiscal(d.descricao, 255),
          },
        },
        valores: {
          vServPrest: { vServ: d.valor.toFixed(2) },
          trib: { tribMun: { tribISSQN: "1", tpRetISSQN: "1" }, totTrib: d.opcaoSimples === "3" ? { pTotTribSN: (d.aliquotaSimples ?? 0).toFixed(2) } : { indTotTrib: "0" } },
        },
      },
    },
  }).end({ prettyPrint: false });
  return { xml, id };
}

export function abrirCertificado(pfxBase64: string, senha: string): Credencial {
  const asn1 = forge.asn1.fromDer(forge.util.decode64(pfxBase64));
  const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha);
  const bags = (tipo: string) => p12.getBags({ bagType: tipo })[tipo] ?? [];
  const chave = bags(forge.pki.oids.pkcs8ShroudedKeyBag)[0]?.key;
  const certs = bags(forge.pki.oids.certBag).flatMap((b) => (b.cert ? [b.cert] : []));
  // O A1 costuma trazer a cadeia junto: o certificado da empresa é o que casa com a chave privada.
  const modulo = (chave as forge.pki.rsa.PrivateKey | undefined)?.n.toString(16);
  const cert = certs.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.toString(16) === modulo);
  if (!chave || !cert) throw new Error("O arquivo do certificado não tem a chave e o certificado da empresa.");
  return { cert: forge.pki.certificateToPem(cert), chave: forge.pki.privateKeyToPem(chave) };
}

export function assinarDps(xml: string, id: string, c: Credencial): string {
  const assinatura = new SignedXml({
    privateKey: c.chave,
    publicCert: c.cert,
    signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    canonicalizationAlgorithm: C14N,
  });
  assinatura.addReference({
    xpath: "//*[local-name(.)='infDPS']",
    uri: `#${id}`,
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", C14N],
    digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
  });
  assinatura.computeSignature(xml, { location: { reference: "//*[local-name(.)='infDPS']", action: "after" } });
  return assinatura.getSignedXml();
}
