import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { LetterheadHeader, LetterheadFooter } from "@/lib/letterhead-pdf";
import type { ClinicIdentity } from "@/lib/clinic-identity";
import { BLANK, buildClauses, cpfBr, type ContractInput } from "@/lib/service-contract-pure";

// Cores da marca (brand/cores.json). Só o petróleo é texto; as outras são faixas.
// ui-exempt-start: react-pdf não lê variável CSS (hex exigido); cores da marca (brand/cores.json)
const PETROLEO = "#065264";
const styles = StyleSheet.create({
  page: { padding: 40, paddingBottom: 60, fontSize: 10, fontFamily: "Helvetica", color: "#1a1a1a", lineHeight: 1.45 },
  faixa: { flexDirection: "row", height: 4, marginBottom: 14 },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold", color: PETROLEO, textAlign: "center", marginBottom: 14 },
  parties: { marginBottom: 10, textAlign: "justify" },
  bold: { fontFamily: "Helvetica-Bold" },
  clause: { marginTop: 8 },
  clauseTitle: { fontFamily: "Helvetica-Bold", color: PETROLEO, marginBottom: 3 },
  p: { marginBottom: 3, textAlign: "justify" },
  sign: { marginTop: 36, flexDirection: "row", justifyContent: "space-between" },
  signBox: { width: "46%", borderTop: "1 solid #1a1a1a", paddingTop: 4, fontSize: 9 },
  local: { marginTop: 20, textAlign: "center" },
});
// ui-exempt-end

export function ServiceContractDocument({ clinic, data }: { clinic: ClinicIdentity; data: ContractInput }) {
  const { patient, payer } = data;
  const contratante = payer ?? { nome: patient.nome, cpf: patient.cpf, rg: null, relacao: null, email: null, telefone: null, endereco: null };
  const ehResponsavel = payer && payer.nome !== patient.nome;
  return (
    <Document title={`Contrato de Prestação de Serviços — ${patient.nome}`}>
      <Page size="A4" style={styles.page}>
        <LetterheadHeader clinic={clinic} />
        {/* ui-exempt-start: faixa tricolor da marca no PDF (hex exigido pelo react-pdf) */}
        <View style={styles.faixa}>
          <View style={{ flex: 1, backgroundColor: "#FDC51D" }} />
          <View style={{ flex: 1, backgroundColor: "#07C5C8" }} />
          <View style={{ flex: 1, backgroundColor: "#FB3D6A" }} />
        </View>
        {/* ui-exempt-end */}
        <Text style={styles.title}>CONTRATO DE PRESTAÇÃO DE SERVIÇOS TERAPÊUTICOS</Text>

        <Text style={styles.parties}>
          <Text style={styles.bold}>CONTRATADA: </Text>
          {data.clinic.razaoSocial ?? data.clinic.nome}
          {data.clinic.cnpj ? `, CNPJ ${data.clinic.cnpj}` : ""}
          {data.clinic.endereco ? `, com sede em ${data.clinic.endereco}` : ""}, nome fantasia {data.clinic.nome}.
        </Text>
        <Text style={styles.parties}>
          <Text style={styles.bold}>CONTRATANTE{ehResponsavel ? " (RESPONSÁVEL FINANCEIRO)" : ""}: </Text>
          {contratante.nome}, CPF {cpfBr(contratante.cpf) || BLANK}, RG {contratante.rg || BLANK}
          {contratante.telefone ? `, telefone ${contratante.telefone}` : ""}
          {contratante.email ? `, e-mail ${contratante.email}` : ""}
          {contratante.endereco ? `, residente em ${contratante.endereco}` : ""}
          {ehResponsavel ? `, ${contratante.relacao ? `${contratante.relacao} e ` : ""}responsável financeiro` : ""}
          {ehResponsavel ? (
            <Text>
              {" "}
              do(a) paciente <Text style={styles.bold}>{patient.nome}</Text>, CPF {cpfBr(patient.cpf) || BLANK}
            </Text>
          ) : (
            ", também paciente"
          )}
          .
        </Text>
        <Text style={styles.parties}>As partes acima concordam com as cláusulas a seguir.</Text>

        {buildClauses(data).map((c) => (
          <View key={c.title} style={styles.clause} wrap={false}>
            <Text style={styles.clauseTitle}>{c.title}</Text>
            {c.paragraphs.map((t, i) => (
              <Text key={i} style={styles.p}>
                {t}
              </Text>
            ))}
          </View>
        ))}

        <Text style={styles.local}>{data.clinic.cidade || BLANK}, ____ de ______________ de ________.</Text>
        <View style={styles.sign} wrap={false}>
          <Text style={styles.signBox}>CONTRATANTE — {contratante.nome}</Text>
          <Text style={styles.signBox}>CONTRATADA — {data.clinic.nome}</Text>
        </View>
        <LetterheadFooter clinic={clinic} />
      </Page>
    </Document>
  );
}
