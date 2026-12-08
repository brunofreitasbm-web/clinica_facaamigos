import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { LetterheadHeader, LetterheadFooter } from "@/lib/letterhead-pdf";
import { CONFIDENTIAL_NOTICE, METHOD_NAME } from "@/lib/playground/report-protocol-texts";
import type { ClinicIdentity } from "@/lib/clinic-identity";

/**
 * Relatório de Avaliação Inicial (linha de base) para a família. Não faz query
 * nem calcula nada: recebe tudo resolvido, como lib/at-school-report-pdf.tsx.
 */

const PETROLEO = "#065264";

const styles = StyleSheet.create({
  page: { paddingTop: 34, paddingHorizontal: 40, paddingBottom: 70, fontSize: 10, fontFamily: "Helvetica", color: "#1a1a1a" },
  // lineHeight vai em cada Text com fontSize: na Page some a numeração e em View o espaço dobra (react-pdf).
  banner: { backgroundColor: "#faf1de", borderLeft: "3 solid #c99020", paddingVertical: 4, paddingHorizontal: 8, marginBottom: 12, fontSize: 8, fontFamily: "Helvetica-Bold", color: "#574009" },
  bottomNotice: { position: "absolute", bottom: 40, left: 40, right: 40, fontSize: 7, color: "#574009", textAlign: "center" },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold", color: PETROLEO, lineHeight: 1.3 },
  subtitle: { fontSize: 9, color: "#555", marginTop: 3 },
  sectionTitle: { fontSize: 11, fontFamily: "Helvetica-Bold", color: PETROLEO, marginTop: 14, marginBottom: 6, paddingBottom: 3, borderBottom: "1 solid #b8d6dc" },
  subTitle: { fontFamily: "Helvetica-Bold", color: PETROLEO, marginTop: 6, marginBottom: 2 },
  paragraph: { fontSize: 10, lineHeight: 1.45, marginBottom: 5, textAlign: "justify" },
  bold: { fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", marginBottom: 2 },
  label: { width: 120, fontFamily: "Helvetica-Bold" },
  value: { flex: 1, fontSize: 10, lineHeight: 1.4 },
  item: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 14 },
  reference: { fontSize: 8.5, marginBottom: 3 },
  tableRow: { flexDirection: "row", borderBottom: "0.5 solid #ccc", paddingVertical: 3, fontSize: 8.5 },
  tableHead: { flexDirection: "row", backgroundColor: PETROLEO, color: "#fff", paddingVertical: 4, fontSize: 8, fontFamily: "Helvetica-Bold" },
  tableTotal: { flexDirection: "row", backgroundColor: "#e1eef0", paddingVertical: 4, fontSize: 8.5, fontFamily: "Helvetica-Bold" },
  cellArea: { width: "30%", paddingHorizontal: 4 },
  cellNumber: { width: "14%", textAlign: "center" },
  cellHint: { fontSize: 7, color: "#555", marginTop: 3 },
  signatureLine: { marginTop: 3 },
  signature: { marginTop: 44, width: 270, borderTop: "1 solid #555", paddingTop: 5 },
});

export type ReportDomainRow = {
  domain: string;
  observes: string | null;
  evaluated: number;
  mastered: number;
  emerging: number;
  toLearn: number;
  pct: number;
};

export type ReportNarrative = {
  demand: string;
  behavior: string;
  mastered: string;
  emerging: string;
  toLearn: string;
  synthesis: string;
  goals: string[];
  referrals: string[];
  guidance: { title: string; text: string }[];
};

export type PlaygroundReportProps = {
  clinic: ClinicIdentity;
  patientName: string;
  birthDateWithAge: string;
  guardian: string;
  locationName: string;
  issuedAt: string;
  instrument: string;
  sessions: string;
  evaluators: string;
  protocolIntro: string;
  scaleLegend: { label: string; meaning: string }[];
  references: string[];
  domains: ReportDomainRow[];
  total: Omit<ReportDomainRow, "domain" | "observes">;
  narrative: ReportNarrative;
  reassessmentBy: string;
  signerName: string;
  signerCouncil: string;
  signedPlaceAndDate: string;
};

/** `keep` impede que a seção quebre entre páginas (blocos curtos). */
function Section({ title, keep, children }: { title: string; keep?: boolean; children: React.ReactNode }) {
  return (
    <View wrap={!keep}>
      <Text style={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function List({ items, numbered }: { items: React.ReactNode[]; numbered?: boolean }) {
  return (
    <View>
      {items.map((item, i) => (
        <View key={i} style={styles.item} wrap={false}>
          <Text style={styles.bullet}>{numbered ? `${i + 1}.` : "•"}</Text>
          <Text style={styles.value}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function Numbers({ row }: { row: PlaygroundReportProps["total"] }) {
  return (
    <>
      {[row.evaluated, row.mastered, row.emerging, row.toLearn, `${row.pct}%`].map((n, i) => (
        <Text key={i} style={styles.cellNumber}>
          {n}
        </Text>
      ))}
    </>
  );
}

export function PlaygroundReportDocument(p: PlaygroundReportProps) {
  const { narrative } = p;
  return (
    <Document title={`Relatório de Avaliação Inicial — ${p.patientName}`} language="pt-BR">
      <Page size="A4" style={styles.page}>
        <LetterheadHeader clinic={p.clinic} />
        <Text style={styles.banner} fixed>
          {CONFIDENTIAL_NOTICE.toUpperCase()}
        </Text>

        <Text style={styles.title}>Relatório de Avaliação Inicial · {METHOD_NAME}</Text>
        <Text style={styles.subtitle}>Linha de base para as próximas reavaliações</Text>

        <Section title="1. Identificação do paciente">
          <Field label="Criança" value={p.patientName} />
          <Field label="Data de nascimento" value={p.birthDateWithAge} />
          <Field label="Responsável" value={p.guardian} />
          <Field label="Local" value={`${METHOD_NAME}, ${p.locationName}`} />
          <Field label="Emissão" value={p.issuedAt} />
        </Section>

        <Section title="2. Descrição da demanda · evolução da anamnese">
          <Text style={styles.paragraph}>{narrative.demand}</Text>
        </Section>

        <Section title="3. Protocolos adotados">
          <Field label="Instrumento" value={p.instrument} />
          <Field label="Sessões realizadas" value={p.sessions} />
          <Field label="Avaliadores" value={p.evaluators} />
          <Field
            label="Aplicação"
            value={`${METHOD_NAME}: observação direta da criança em brincadeira livre e em atividades propostas, sem caráter de prova.`}
          />
        </Section>

        <Section title="4. Referências bibliográficas e científicas">
          {p.references.map((r) => (
            <Text key={r} style={styles.reference}>
              {r}
            </Text>
          ))}
        </Section>

        <Section title="5. Como ler o protocolo" keep>
          <Text style={styles.paragraph}>{p.protocolIntro}</Text>
          <List
            items={p.scaleLegend.map((s) => (
              <Text key={s.label}>
                <Text style={styles.bold}>{s.label}: </Text>
                {s.meaning}
              </Text>
            ))}
          />
          <Text style={styles.paragraph}>
            O aproveitamento (%) resume cada área. Não é nota nem comparação com outras crianças: é o ponto de partida da
            própria criança. O resultado descreve o que foi visto nestas sessões e neste ambiente, e não é diagnóstico.
          </Text>
        </Section>

        <Section title={`6. Resultados (linha de base em ${p.issuedAt})`} keep>
          <View style={styles.tableHead} wrap={false}>
            <Text style={styles.cellArea}>Área e o que observa</Text>
            {["Itens", "Já faz", "Em desenvolvimento", "Precisa aprender", "Aproveitamento"].map((h) => (
              <Text key={h} style={styles.cellNumber}>
                {h}
              </Text>
            ))}
          </View>
          {p.domains.map((d) => (
            <View key={d.domain} style={styles.tableRow} wrap={false}>
              <View style={styles.cellArea}>
                <Text>{d.domain}</Text>
                {d.observes && <Text style={styles.cellHint}>{d.observes}</Text>}
              </View>
              <Numbers row={d} />
            </View>
          ))}
          <View style={styles.tableTotal} wrap={false}>
            <Text style={styles.cellArea}>Total</Text>
            <Numbers row={p.total} />
          </View>
        </Section>

        {(
          [
            ["Como a criança se mostrou", narrative.behavior],
            ["O que já faz", narrative.mastered],
            ["O que está em desenvolvimento", narrative.emerging],
            ["O que precisa aprender", narrative.toLearn],
          ] as const
        ).map(([title, text], i) => (
          // Cada bloco é inteiro; o título da seção anda junto com o primeiro.
          <View key={title} wrap={false}>
            {i === 0 && <Text style={styles.sectionTitle}>7. Análise</Text>}
            <Text style={styles.subTitle}>{title}</Text>
            <Text style={styles.paragraph}>{text}</Text>
          </View>
        ))}

        <Section title="8. Conclusão">
          <Text style={styles.paragraph}>{narrative.synthesis}</Text>
          <Text style={styles.subTitle} minPresenceAhead={40}>
            Objetivos para os próximos seis meses
          </Text>
          <List numbered items={narrative.goals} />
          <Text style={styles.subTitle} minPresenceAhead={40}>
            Encaminhamentos
          </Text>
          <List items={narrative.referrals} />
          <Text style={styles.subTitle} minPresenceAhead={40}>
            Orientações para a família
          </Text>
          <List
            items={narrative.guidance.map((g) => (
              <Text key={g.title}>
                <Text style={styles.bold}>{g.title} </Text>
                {g.text}
              </Text>
            ))}
          />
        </Section>

        {/* Assinatura nunca se separa da reavaliação e da validade. */}
        <View wrap={false}>
          <Text style={styles.sectionTitle}>9. Reavaliação, validade e assinatura</Text>
          <Field
            label="Reavaliação"
            value={`Recomendada em 6 meses (${p.reassessmentBy}), com o mesmo instrumento, comparando com esta linha de base.`}
          />
          <Field
            label="Validade"
            value="6 meses a partir da emissão. Depois disso, os resultados podem não representar mais o desenvolvimento da criança."
          />
          <View style={styles.signature}>
            <Text style={styles.bold}>{p.signerName}</Text>
            <Text style={styles.signatureLine}>{p.signerCouncil}</Text>
            <Text style={styles.signatureLine}>{p.clinic.nomeFantasia}</Text>
            <Text style={styles.signatureLine}>{p.signedPlaceAndDate}</Text>
          </View>
        </View>

        <Text style={styles.bottomNotice} fixed>
          {CONFIDENTIAL_NOTICE} Entrega a terceiros somente com autorização do responsável.
        </Text>
        <LetterheadFooter clinic={p.clinic} />
      </Page>
    </Document>
  );
}
