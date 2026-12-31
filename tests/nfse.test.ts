import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { expect } from "./helpers/expect.ts";
import { abrirCertificado, assinarDps, montarDps, type DadosDps } from "../lib/nfse/dps.ts";
import { cifrar, dadosDoCertificado, decifrar } from "../lib/nfse/config.ts";
import { lerResposta } from "../lib/nfse/transporte.ts";

const dados: DadosDps = {
  emitidaEm: new Date("2026-12-08T02:00:00Z"),
  competencia: new Date("2026-12-08T02:00:00Z"),
  numero: 7,
  cnpjPrestador: "22.161.197/0001-83",
  tomador: { cpf: "123.456.789-09", nome: "Responsável Teste" },
  municipio: "1501402",
  serie: "1",
  codigoServico: "040801",
  opcaoSimples: "3",
  aliquotaSimples: 6,
  descricao: "Atendimento terapêutico",
  valor: 1690,
};

function certificadoDeTeste(senha: string) {
  const chaves = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(2026, 0, 1);
  cert.validity.notAfter = new Date(2030, 0, 1);
  const nome = [{ name: "commonName", value: "teste" }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary").toString("base64");
}

describe("DPS da clínica", () => {
  it("usa serviço de saúde, sem grupo de evento, com o dia local de Belém", () => {
    const { xml, id } = montarDps(dados);
    expect(id).toBe("DPS150140222216119700018300001000000000000007");
    expect(xml.includes("<tpAmb>2</tpAmb>")).toBe(true);
    expect(xml.includes("<dCompet>2026-12-07</dCompet>")).toBe(true);
    expect(xml.includes("<cTribNac>040801</cTribNac>")).toBe(true);
    expect(xml.includes("<vServ>1690.00</vServ>")).toBe(true);
    expect(xml.includes("atvEvento")).toBe(false);
  });
  it("só informa o regime de apuração do Simples para quem é ME/EPP", () => {
    expect(montarDps(dados).xml.includes("regApTribSN")).toBe(true);
    expect(montarDps({ ...dados, opcaoSimples: "1" }).xml.includes("regApTribSN")).toBe(false);
  });
  it("segue o leiaute 1.02: campos novos na ordem do esquema", () => {
    const { xml } = montarDps(dados);
    expect(xml.includes('versao="1.02"')).toBe(true);
    expect(xml.includes("<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>")).toBe(true);
    expect(xml.includes("</toma><indDest>0</indDest><serv>")).toBe(true);
  });
  it("código municipal e NBS entram antes da descrição, e só quando preenchidos", () => {
    const { xml } = montarDps({ ...dados, codigoMunicipal: "001", codigoNbs: "123019200" });
    expect(xml.includes("<cTribNac>040801</cTribNac><cTribMun>001</cTribMun><cNBS>123019200</cNBS><xDescServ>")).toBe(true);
    expect(montarDps(dados).xml.includes("<cTribNac>040801</cTribNac><xDescServ>")).toBe(true);
  });
  it("Simples informa o percentual de tributos, nunca indTotTrib (E0712)", () => {
    const { xml } = montarDps(dados);
    expect(xml.includes("<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>")).toBe(true);
    expect(xml.includes("indTotTrib")).toBe(false);
  });
  it("abre o A1 e assina de forma verificável", () => {
    const cred = abrirCertificado(certificadoDeTeste("segredo"), "segredo");
    const { xml, id } = montarDps(dados);
    const assinado = assinarDps(xml, id, cred);
    const conferencia = new SignedXml({ publicCert: cred.cert });
    conferencia.loadSignature(assinado.match(/<Signature[\s\S]*<\/Signature>/)![0]);
    expect(conferencia.checkSignature(assinado)).toBe(true);
    expect(assinado.includes(`<Reference URI="#${id}">`)).toBe(true);
  });
});

describe("certificado guardado", () => {
  it("volta igual com a mesma chave e não abre com outra", () => {
    const guardado = cifrar({ pfx: "abc", senha: "segredo" }, "chave-a");
    expect(guardado.includes("segredo")).toBe(false);
    expect(decifrar(guardado, "chave-a").senha).toBe("segredo");
    let abriu = true;
    try { decifrar(guardado, "chave-b"); } catch { abriu = false; }
    expect(abriu).toBe(false);
  });
  it("lê titular e validade", () => {
    const dados = dadosDoCertificado(abrirCertificado(certificadoDeTeste("x"), "x").cert);
    expect(dados.titular).toBe("teste");
    expect(dados.validade.getUTCFullYear() >= 2029).toBe(true);
  });
});

describe("resposta do Sistema Nacional", () => {
  it("lê a nota autorizada", () => {
    const nfse = gzipSync("<NFSe><nNFSe>42</nNFSe></NFSe>").toString("base64");
    const r = lerResposta(201, JSON.stringify({ chaveAcesso: "ABC", nfseXmlGZipB64: nfse }));
    expect(r.autorizada).toBe(true);
    expect(r.numero).toBe("42");
    expect(r.chave).toBe("ABC");
  });
  it("traz o motivo da rejeição", () => {
    const r = lerResposta(400, JSON.stringify({ erros: [{ Codigo: "E0014", Descricao: "DPS já enviada" }] }));
    expect(r.autorizada).toBe(false);
    expect(r.codigos.includes("E0014")).toBe(true);
    expect(r.erro).toBe("E0014: DPS já enviada");
  });
});
