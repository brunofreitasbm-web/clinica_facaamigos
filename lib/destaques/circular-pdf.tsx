import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ClinicIdentity } from "@/lib/clinic-identity";
import { LetterheadFooter, LetterheadHeader } from "@/lib/letterhead-pdf";
import { nomeDoGrupo, nomeDoMes, type Destaque } from "./pure";

// ui-exempt-start: react-pdf não lê variável CSS, o hex é exigido
const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 60, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 12, color: "#1a3f35", lineHeight: 1.5 },
  titulo: { fontSize: 24, fontFamily: "Helvetica-Bold", color: "#065264", marginTop: 24, lineHeight: 1.2 },
  intro: { marginTop: 12, marginBottom: 24 },
  item: { border: "1 solid #cfd8d5", borderRadius: 8, padding: 16, marginBottom: 12 },
  funcao: { fontSize: 11, color: "#4a5f58" },
  nome: { fontSize: 18, fontFamily: "Helvetica-Bold", lineHeight: 1.3 },
  fecho: { marginTop: 16 },
});
// ui-exempt-end

/** Circular de uma página: só os destaques, nunca o ranking nem a nota de ninguém. */
export function CircularDestaques({ clinic, mes, destaques }: { clinic: ClinicIdentity; mes: string; destaques: Destaque[] }) {
  return (
    <Document title={`Destaques de ${nomeDoMes(mes)}`} language="pt-BR">
      <Page size="A4" style={s.page}>
        <LetterheadHeader clinic={clinic} />
        <Text style={s.titulo}>Destaques de {nomeDoMes(mes)}</Text>
        <Text style={s.intro}>A clínica reconhece quem mais se destacou no cuidado com as famílias e com os prazos do mês.</Text>
        {destaques.map((d) => (
          <View key={d.pessoaId} style={s.item} wrap={false}>
            <Text style={s.funcao}>{nomeDoGrupo(d.grupo)}{d.tipo === "meta" ? ", meta atingida" : ""}</Text>
            <Text style={s.nome}>{d.nome}</Text>
            <Text>{d.motivo}</Text>
          </View>
        ))}
        <Text style={s.fecho}>Parabéns, e obrigado a toda a equipe pelo trabalho do mês.</Text>
        <LetterheadFooter clinic={clinic} />
      </Page>
    </Document>
  );
}
