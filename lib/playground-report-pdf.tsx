import { percent, type OtherResult, type ProtocolBlock } from "./playground/report-other-pure";
import { CFP_REFERENCE } from "./playground/report-other-texts";
import { Fragment } from "react";
import { Document, Font, Image, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { LOGO_VERTICAL_PNG_BASE64 } from "@/lib/brand-assets";
import type { ClinicIdentity } from "@/lib/clinic-identity";
import * as F from "@/lib/brand-fonts";
import * as T from "@/lib/playground/report-protocol-texts";
import { fmt, totals, type Change, type DomainResult, type Level } from "@/lib/playground/report-pure";

/**
 * Relatório psicológico (avaliação e reavaliação) no formato validado pela
 * psicóloga. Não faz query: recebe os resultados e os textos já revisados.
 */

Font.register({
  family: "Nunito",
  fonts: [{ src: F.NUNITO_400 }, { src: F.NUNITO_700, fontWeight: 700 }],
});
Font.register({ family: "Fredoka", src: F.FREDOKA_600, fontWeight: 600 });

const TITLE = { fontFamily: "Fredoka", fontWeight: 600 } as const;
const BOLD = { fontFamily: "Nunito", fontWeight: 700 } as const;

// ui-exempt-start: react-pdf não lê variável CSS (hex exigido); cores da marca (brand/cores.json)
const PETROLEO = "#065264";
const ROSA = "#FB3D6A";
const TURQUESA = "#07C5C8";
const AMARELO = "#FDC51D";
const ANTERIOR = "#8fb9c2";

// lineHeight só em Text com fontSize: na Page some a numeração (react-pdf).
const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingHorizontal: 56, paddingBottom: 100, fontSize: 10, fontFamily: "Nunito", color: "#1a1a1a" },
  logo: { width: 120, alignSelf: "center" },
  motto: { fontSize: 9, color: PETROLEO, textAlign: "center", marginTop: 6, marginBottom: 16 },
  title: { fontSize: 15, ...TITLE, color: PETROLEO, textAlign: "center", lineHeight: 1.3, marginBottom: 6 },
  section: { fontSize: 12.5, ...TITLE, color: PETROLEO, marginTop: 14, marginBottom: 6 },
  sub: { fontSize: 11, ...TITLE, color: PETROLEO, marginTop: 8, marginBottom: 4 },
  p: { fontSize: 10, lineHeight: 1.45, marginBottom: 6, textAlign: "justify" },
  bold: { ...BOLD },
  small: { fontSize: 8.5, color: "#555", marginTop: 2 },
  tiles: { flexDirection: "row", gap: 6, marginVertical: 8 },
  tile: { flex: 1, border: "1 solid #b8d6dc", borderTop: `3 solid ${PETROLEO}`, padding: 6 },
  tileLabel: { fontSize: 8, color: "#444" },
  tileValue: { fontSize: 14, ...BOLD, color: PETROLEO, marginTop: 2 },
  chartRow: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  chartLabel: { width: 190, fontSize: 8.5, paddingRight: 6 },
  track: { width: 220, borderLeft: "1 solid #777" },
  barLine: { flexDirection: "row", alignItems: "center", height: 11 },
  barValue: { fontSize: 8, lineHeight: 1, marginLeft: 4 },
  legend: { flexDirection: "row", gap: 14, marginBottom: 6, fontSize: 8.5 },
  swatch: { width: 10, height: 7, marginRight: 4, marginTop: 1 },
  signature: { marginTop: 48, width: 270, alignSelf: "center", borderTop: "1 solid #555", paddingTop: 4, textAlign: "center" },
  footer: { position: "absolute", left: 56, right: 56, bottom: 22 },
  stripes: { flexDirection: "row", height: 3, marginBottom: 4 },
  footerText: { fontSize: 7.5, color: "#444", textAlign: "center", marginBottom: 1 },
  pageInfo: { position: "absolute", left: 56, right: 56, bottom: 84, fontSize: 8, color: "#444", textAlign: "right" },
});
// ui-exempt-end

export type PlaygroundReportProps = {
  clinic: ClinicIdentity;
  identification: [label: string, value: string][];
  patientName: string;
  demand: string;
  periodAndPlace: string;
  sessionFormat: string;
  encounters: string;
  methodPlace: string;
  sessionsCount: number;
  results: DomainResult[];
  /** Protocolos além do VB-MAPP; `results` vazio = avaliação sem VB-MAPP. */
  others: ProtocolBlock[];
  /** Detalhamento (IA, revisado) por domínio avaliado, chave = nome no banco. */
  details: Record<string, string>;
  /** Recomendação e objetivo do PEI dos domínios sem texto validado (revisados na tela). */
  recommendations?: Record<string, string>;
  goals?: Record<string, string>;
  observations: { text: string; byline: string }[];
  familySummary: [title: string, text: string][];
  referrals: { name: string; text: string }[];
  signedPlaceAndDate: string;
  signerName: string;
  signerCouncil: string;
  includePlan: boolean;
  /** Presente só na reavaliação. */
  previous?: { label: string; results: DomainResult[]; change: Change };
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <Text style={styles.section} minPresenceAhead={50}>
        {title}
      </Text>
      {children}
    </>
  );
}

function P({ lead, children }: { lead?: string; children: React.ReactNode }) {
  return (
    <Text style={styles.p}>
      {lead && <Text style={styles.bold}>{lead} </Text>}
      {children}
    </Text>
  );
}

function Footer({ clinic, label, rubricAll }: { clinic: ClinicIdentity; label: string; rubricAll?: boolean }) {
  const contact = [clinic.site?.replace(/^https?:\/\/|\/$/g, ""), clinic.whatsapp && `WhatsApp ${clinic.whatsapp}`].filter(Boolean);
  return (
    <>
      {/* Rubrica da 1ª à penúltima lauda; a última leva a assinatura (CFP 06/2019, art. 5º §8º). */}
      <Text
        style={styles.pageInfo}
        fixed
        render={({ subPageNumber, subPageTotalPages }) =>
          `${rubricAll || subPageNumber < subPageTotalPages ? "Rubrica: ______________    " : ""}${label}página ${subPageNumber} de ${subPageTotalPages}`
        }
      />
      <View style={styles.footer} fixed>
        <View style={styles.stripes}>
          <View style={{ flex: 3, backgroundColor: TURQUESA }} />
          <View style={{ flex: 1, backgroundColor: AMARELO }} />
          <View style={{ flex: 0.5, backgroundColor: ROSA }} />
        </View>
        <Text style={[styles.footerText, styles.bold]}>FaçaAmigos — Centro de Terapia Comportamental</Text>
        {clinic.endereco && <Text style={styles.footerText}>{clinic.endereco}</Text>}
        {contact.length > 0 && <Text style={styles.footerText}>{contact.join(" · ")}</Text>}
        <Text style={styles.footerText}>{T.CONFIDENTIAL_NOTICE}</Text>
      </View>
    </>
  );
}

const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));
const levelText = (value: number | null, max: number) => (value === null ? "não avaliado" : `${fmt(value)} de ${max}`);

function Panel({ p }: { p: PlaygroundReportProps }) {
  const now = totals(p.results);
  const before = p.previous && totals(p.previous.results);
  const tiles: [string, string, string][] = [
    ["Pontuação total", `${fmt(now.points)} de 170`, before ? `${signed(now.points - before.points)} vs. avaliação anterior` : "linha de base"],
    ["Nível de trabalho", `Nível ${now.workingLevel}`, before ? `antes: Nível ${before.workingLevel}` : "de 3 níveis"],
    ["Domínios avaliados", `${now.evaluatedDomains} de ${now.totalDomains}`, before ? `antes: ${before.evaluatedDomains}` : "linha de base"],
    ["Sessões realizadas", String(p.sessionsCount), "base desta pontuação"],
  ];
  return (
    <View style={styles.tiles} wrap={false}>
      {tiles.map(([label, value, compare]) => (
        <View key={label} style={styles.tile}>
          <Text style={styles.tileLabel}>{label}</Text>
          <Text style={styles.tileValue}>{value}</Text>
          <Text style={styles.small}>{compare}</Text>
        </View>
      ))}
    </View>
  );
}

function Bar({ value, color, label }: { value: number | null; color: string; label?: string }) {
  return (
    <View style={styles.barLine}>
      {value !== null && <View style={{ width: (value / 5) * 190, height: 7, backgroundColor: color }} />}
      <Text style={styles.barValue}>{value === null ? "— não avaliado" : (label ?? fmt(value))}</Text>
    </View>
  );
}

function Profile({ p }: { p: PlaygroundReportProps }) {
  const before = new Map(p.previous?.results.map((r) => [r.text.key, r.byLevel]));
  return (
    <>
      <Text style={styles.sub} minPresenceAhead={120}>
        Perfil de marcos (pontos de 0 a 5 por domínio em cada nível)
      </Text>
      {p.previous && (
        <View style={styles.legend}>
          {(
            [
              [ANTERIOR, p.previous.label],
              [PETROLEO, "Avaliação atual"],
            ] as const
          ).map(([color, label]) => (
            <View key={label} style={{ flexDirection: "row" }}>
              <View style={[styles.swatch, { backgroundColor: color }]} />
              <Text>{label}</Text>
            </View>
          ))}
        </View>
      )}
      {([1, 2, 3] as Level[]).map((level) => {
        const rows = p.results.filter((r) => r.text.levels.includes(level));
        const empty = rows.every((r) => r.byLevel[level] === null && (before.get(r.text.key)?.[level] ?? null) === null);
        if (empty) return <Text key={level} style={styles.p}>Nível {level}: não avaliado neste momento.</Text>;
        return (
          <View key={level} wrap={false} style={{ marginBottom: 8 }}>
            <Text style={[styles.bold, { marginBottom: 4 }]}>Nível {level}</Text>
            {rows.map((r) => (
              <View key={r.text.key} style={styles.chartRow}>
                <Text style={styles.chartLabel}>{r.text.label}</Text>
                <View style={styles.track}>
                  {p.previous && <Bar value={before.get(r.text.key)?.[level] ?? null} color={ANTERIOR} />}
                  <Bar value={r.byLevel[level]} color={PETROLEO} />
                </View>
              </View>
            ))}
          </View>
        );
      })}
      <Text style={styles.small}>Fonte: marcos do VB-MAPP pontuados nas sessões desta avaliação.</Text>
    </>
  );
}

function Domain({ r, letter, p }: { r: DomainResult; letter: string; p: PlaygroundReportProps }) {
  const max = r.text.levels.length * 5;
  const before = p.previous?.results.find((x) => x.text.key === r.text.key);
  const evaluated = r.average !== null;
  const byLevel = r.text.levels.map((l) => `Nível ${l}: ${r.byLevel[l] === null ? "não pontuado" : `${fmt(r.byLevel[l])} de 5`}`).join("; ");
  const prefix =
    r.classification === "consolidado"
      ? "manter e generalizar as habilidades já demonstradas e "
      : r.classification === "avançado"
        ? ""
        : "priorizar o ensino sistemático das habilidades ainda não consolidadas e ";
  return (
    <>
      <View wrap={false}>
        <Text style={styles.sub}>
          {letter}) {r.text.label} — {evaluated ? `${fmt(r.points)} de ${max} pontos` : "não avaliado neste momento"}.
        </Text>
        <P>{r.text.definition}</P>
      </View>
      {evaluated ? (
        <>
          <P>
            <Text style={styles.bold}>Pontuação obtida: </Text>
            {fmt(r.points)} de {max} pontos possíveis no domínio ({byLevel}), o que, considerando apenas os níveis pontuados,
            corresponde a um repertório {r.classification}. {T.DETAIL_CAVEAT}
          </P>
          {before && before.average !== null && (
            <P lead="Evolução:">
              de {fmt(before.points)} para {fmt(r.points)} pontos ({signed(r.points - before.points)}); repertório antes{" "}
              {before.classification}.
            </P>
          )}
          {p.details[r.text.key] && <P lead="Detalhamento:">{p.details[r.text.key]}</P>}
          {!r.text.recommendation && p.recommendations?.[r.text.key] && (
            <P lead="Recomendação para este domínio:">{p.recommendations[r.text.key]}</P>
          )}
          {r.text.recommendation && (
            <P lead="Recomendação para este domínio:">
              Considerando o repertório {r.classification === "intermediário, em aquisição" ? "em aquisição" : r.classification} neste domínio, recomenda-se {prefix}
              {r.text.recommendation}.
            </P>
          )}
        </>
      ) : (
        <>
          <P>{T.NOT_EVALUATED}</P>
          <P lead="Recomendação para este domínio:">{T.NOT_EVALUATED_RECOMMENDATION}</P>
        </>
      )}
    </>
  );
}

const share = (r: OtherResult) => Math.round((r.average ?? 0) * 20);

/** Resultados de um protocolo além do VB-MAPP: total, domínios e perfil em percentual. */
function Other({ block, p }: { block: ProtocolBlock; p: PlaygroundReportProps }) {
  const { text, results, previous } = block;
  const now = percent(results);
  const before = previous && percent(previous.results);
  const old = new Map(previous?.results.map((r) => [r.key, r]));
  const scored = results.filter((r) => r.average !== null);
  const missing = results.filter((r) => r.average === null);
  const tiles: [string, string, string][] = [
    ["Do máximo possível", `${now.value}%`, before ? `${signed(now.value - before.value)} p.p. vs. avaliação anterior` : "linha de base"],
    ["Pontos", `${fmt(now.points)} de ${now.max}`, before ? `antes: ${fmt(before.points)} de ${before.max}` : "linha de base"],
    ["Domínios avaliados", `${scored.length} de ${results.length}`, previous ? `antes: ${previous.results.filter((r) => r.average !== null).length}` : "linha de base"],
    ["Sessões realizadas", String(p.sessionsCount), "base desta pontuação"],
  ];
  return (
    <>
      <Text style={styles.section} minPresenceAhead={110}>
        {text.label}
      </Text>
      <View style={styles.tiles} wrap={false}>
        {tiles.map(([label, value, compare]) => (
          <View key={label} style={styles.tile}>
            <Text style={styles.tileLabel}>{label}</Text>
            <Text style={styles.tileValue}>{value}</Text>
            <Text style={styles.small}>{compare}</Text>
          </View>
        ))}
      </View>
      {scored.map((r) => {
        const last = old.get(r.key);
        return (
          <Fragment key={r.key}>
            <View wrap={false}>
              <Text style={styles.sub}>
                {r.label} — {fmt(r.points)} de {r.max} pontos ({share(r)}%).
              </Text>
              <P>{r.definition}</P>
            </View>
            <P lead="Repertório:">
              {r.classification}, considerando apenas os itens pontuados. {T.DETAIL_CAVEAT}
            </P>
            {last && last.average !== null && (
              <P lead="Evolução:">
                de {share(last)}% para {share(r)}% do máximo; repertório antes {last.classification}.
              </P>
            )}
            {p.details[r.key] && <P lead="Detalhamento:">{p.details[r.key]}</P>}
            {p.recommendations?.[r.key] && <P lead="Recomendação para este domínio:">{p.recommendations[r.key]}</P>}
          </Fragment>
        );
      })}
      {missing.length > 0 && (
        <P lead="Domínios não avaliados neste momento:">
          {missing.map((r) => r.label).join("; ")}. Nenhuma afirmação é feita sobre o desempenho da criança nesses domínios.{" "}
          {T.NOT_EVALUATED_RECOMMENDATION.replace("este domínio", "esses domínios")}
        </P>
      )}
      <Text style={styles.sub} minPresenceAhead={70}>
        Perfil por domínio (% do máximo nos itens pontuados){previous ? " — avaliação anterior e atual" : ""}
      </Text>
      {scored.map((r) => {
        const last = old.get(r.key);
        return (
          <View key={r.key} style={styles.chartRow} wrap={false}>
            <Text style={styles.chartLabel}>{r.label}</Text>
            <View style={styles.track}>
              {last && <Bar value={last.average} color={ANTERIOR} label={`${share(last)}%`} />}
              <Bar value={r.average} color={PETROLEO} label={`${share(r)}%`} />
            </View>
          </View>
        );
      })}
    </>
  );
}

function Conclusion({ p }: { p: PlaygroundReportProps }) {
  const now = totals(p.results);
  const groups: [string, DomainResult["classification"]][] = [
    ["Repertórios consolidados:", "consolidado"],
    ["Repertórios avançados:", "avançado"],
    ["Repertórios intermediários, em aquisição:", "intermediário, em aquisição"],
    ["Repertórios iniciais, emergentes:", "inicial, emergente"],
    ["Repertórios não demonstrados:", "não demonstrado"],
  ];
  const change = p.previous?.change;
  const vbmapp = p.results.length > 0;
  const all = [
    ...p.results.map((r) => ({ label: r.text.label, average: r.average, classification: r.classification })),
    ...p.others.flatMap((o) => o.results.map((r) => ({ ...r, label: `${r.label} (${o.text.label})` }))),
  ];
  return (
    <Section title={`${vbmapp ? 8 : 6}. CONCLUSÃO`}>
      {vbmapp && (
      <P>
        A Avaliação de Marcos do VB-MAPP evidenciou repertório global de {fmt(now.points)} de 170 pontos, com nível de trabalho
        atual no Nível {now.workingLevel} do protocolo.
      </P>
      )}
      {p.others.map((o) => {
        const total = percent(o.results);
        const c = o.previous?.change;
        return (
          <P key={o.text.label} lead={`${o.text.label}:`}>
            {total.value}% do máximo nos itens pontuados ({fmt(total.points)} de {total.max} pontos).
            {c &&
              ` Na avaliação anterior eram ${percent(o.previous!.results).value}%. Entre os itens pontuados nas duas ocasiões, ${c.gained} foram conquistados, ${c.advanced} avançaram, ${c.kept} se mantiveram e ${c.regressed} recuaram; ${c.newlyEvaluated} foram avaliados pela primeira vez.`}
          </P>
        );
      })}
      {p.previous && change && (
        <P lead="Comparação com a avaliação anterior:">
          eram {fmt(totals(p.previous.results).points)} pontos. Entre os marcos pontuados nas duas ocasiões, {change.gained} foram
          conquistados, {change.advanced} avançaram, {change.kept} se mantiveram e {change.regressed} recuaram; {change.newlyEvaluated}{" "}
          marcos foram avaliados pela primeira vez.
        </P>
      )}
      {groups.map(([lead, classification]) => {
        const list = all.filter((r) => r.classification === classification);
        return list.length === 0 ? null : (
          <P key={lead} lead={lead}>
            {list.map((r) => `${r.label}: ${fmt(r.average!)} de 5`).join("; ")}.
          </P>
        );
      })}
      <Text style={styles.sub} minPresenceAhead={60}>
        Em palavras simples, para a família
      </Text>
      {p.familySummary.map(([title, text]) => (
        <P key={title} lead={`${title}:`}>
          {text}
        </P>
      ))}
      {(vbmapp ? T.CONCLUSION_CAVEATS : [T.CONCLUSION_CAVEATS[1], T.CONCLUSION_CAVEATS[2].replace("do VB-MAPP", "do mesmo roteiro")]).map((text) => (
        <P key={text}>{text}</P>
      ))}
    </Section>
  );
}

function Plan({ p }: { p: PlaygroundReportProps }) {
  const evaluated = p.results.filter((r) => r.average !== null).sort((a, b) => a.average! - b.average!);
  const level = totals(p.results).workingLevel;
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.title}>APÊNDICE — PLANO DE ENSINO INDIVIDUALIZADO (PEI)</Text>
      <P>
        Organiza os domínios avaliados a partir das pontuações lançadas, em ordem crescente de pontuação, que é a ordem de
        prioridade de ensino.
      </P>
      {evaluated.map((r) => (
        <View key={r.text.key} wrap={false}>
          <Text style={styles.sub}>
            {r.text.label} — {fmt(r.average!)} de 5 (Nível {r.text.levels.includes(level) ? level : r.text.levels.at(-1)})
          </Text>
          <P lead="Especialidade responsável:">{r.text.specialty}.</P>
          {(r.text.goal ?? p.goals?.[r.text.key]) && <P lead="Objetivo geral:">{r.text.goal ?? p.goals?.[r.text.key]}</P>}
          <P lead="Objetivo específico:">
            {r.nextMilestone && r.classification !== "consolidado"
              ? `trabalhar o próximo marco do domínio, código ${r.nextMilestone}M do VB-MAPP.`
              : "manter e generalizar o repertório consolidado neste nível e avançar para os marcos seguintes do domínio."}
          </P>
        </View>
      ))}
      {p.others.map((o) => (
        <Fragment key={o.text.label}>
          <Text style={styles.section} minPresenceAhead={80}>
            {o.text.label}
          </Text>
          {o.results
            .filter((r) => r.average !== null)
            .sort((a, b) => a.average! - b.average!)
            .map((r) => (
              <View key={r.key} wrap={false}>
                <Text style={styles.sub}>
                  {r.label} — {share(r)}% do máximo
                </Text>
                <P lead="Objetivo geral:">{r.goal}</P>
                <P lead="Objetivo específico:">
                  {r.nextItem && r.classification !== "consolidado"
                    ? `trabalhar o próximo item ainda não consolidado do domínio (código ${r.nextItem} do roteiro).`
                    : "manter e generalizar o repertório consolidado e avançar para os itens seguintes do domínio."}
                </P>
              </View>
            ))}
        </Fragment>
      ))}
      <Footer clinic={p.clinic} label="Apêndice · " rubricAll />
    </Page>
  );
}

export function PlaygroundReportDocument(p: PlaygroundReportProps) {
  const now = totals(p.results);
  const vbmapp = p.results.length > 0;
  const reassessment = Boolean(p.previous) || p.others.some((o) => o.previous);
  const names = [vbmapp && "VB-MAPP", ...p.others.map((o) => o.text.label)].filter(Boolean).join(", ");
  const title = `RELATÓRIO PSICOLÓGICO — AVALIAÇÃO COMPORTAMENTAL (${names})${reassessment ? " — REAVALIAÇÃO" : ""}`;
  const references = [
    ...(vbmapp ? T.REFERENCES : [CFP_REFERENCE]),
    ...p.others.flatMap((o) => o.text.references),
  ];
  const areas = Object.entries(T.AREAS) as [keyof typeof T.AREAS, string][];
  const ordered = areas.flatMap(([area]) => p.results.filter((r) => r.text.area === area));
  return (
    <Document title={`${title} — ${p.patientName}`} language="pt-BR">
      <Page size="A4" style={styles.page}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- Image do @react-pdf/renderer não tem alt. */}
        <Image src={`data:image/png;base64,${LOGO_VERTICAL_PNG_BASE64}`} style={styles.logo} />
        <Text style={styles.motto}>{T.MOTTO}</Text>
        <Text style={styles.title}>{title}</Text>

        <Section title="1. IDENTIFICAÇÃO">
          {p.identification.map(([label, value]) => (
            <P key={label} lead={`${label}:`}>
              {value}
            </P>
          ))}
        </Section>

        <Section title="2. OBJETIVO DO RELATÓRIO">
          <P>{T.OBJECTIVE}</P>
          {reassessment && (
            <P>
              Por se tratar de reavaliação, este documento apresenta também a evolução em relação à avaliação anterior.
            </P>
          )}
        </Section>

        <Section title="3. DESCRIÇÃO DA DEMANDA">
          <P>{p.demand}</P>
          <P>Este relatório não produz diagnóstico psicológico (Resolução CFP nº 06/2019, art. 11).</P>
        </Section>

        <Section title="4. PROCEDIMENTO">
          <P>{p.periodAndPlace}</P>
          <P lead="4.1 Natureza da intervenção e da observação.">
            {T.PROCEDURE_NATURE} {p.sessionFormat}
          </P>
          {vbmapp && <P lead="4.2 Instrumento utilizado.">{T.PROCEDURE_INSTRUMENT}</P>}
          {p.others.map((o, i) => (
            <P key={o.text.label} lead={!vbmapp && i === 0 ? "4.2 Instrumento utilizado." : `${o.text.label}.`}>
              {o.text.procedure}
            </P>
          ))}
          <P lead="4.3 Método FaçaAmigos — como esta avaliação acontece.">{T.METHOD_INTRO}</P>
          {T.methodSteps(p.encounters, p.methodPlace).map(([name, text], i) => (
            <P key={name} lead={`Etapa ${i + 1} — ${name}:`}>
              {text}
            </P>
          ))}
        </Section>

        <Section title={`5. RESULTADOS DA AVALIAÇÃO${vbmapp ? " — MARCOS DO DESENVOLVIMENTO" : ""}`}>
          {vbmapp ? (
            <>
          <P>
            {T.RESULTS_INTRO} Na Avaliação de Marcos, a pontuação geral foi de {fmt(now.points)} de 170 pontos possíveis (
            {([1, 2, 3] as Level[]).map((l) => `Nível ${l}: ${levelText(now.levels[l].points, now.levels[l].max)}`).join(" — ")}).
          </P>
          <Panel p={p} />
          {ordered.map((r, i) => (
            <Fragment key={r.text.key}>
              {r.text.area !== ordered[i - 1]?.text.area && (
                <Text style={styles.section} minPresenceAhead={110}>
                  Área: {T.AREAS[r.text.area]}.
                </Text>
              )}
              <Domain r={r} letter={"abcdefghijklmnop"[i]} p={p} />
            </Fragment>
          ))}
            </>
          ) : (
            <P>{T.RESULTS_INTRO}</P>
          )}
          {p.others.map((o) => (
            <Other key={o.text.label} block={o} p={p} />
          ))}

          <Text style={styles.sub} minPresenceAhead={70}>
            Observações clínicas registradas na avaliação
          </Text>
          {p.observations.length === 0 && <P>Sem observações incluídas neste relatório.</P>}
          {p.observations.map((o, i) => (
            <View key={i} wrap={false}>
              <Text style={[styles.p, { marginBottom: 1 }]}>{o.text}</Text>
              <Text style={[styles.small, { marginBottom: 8 }]}>({o.byline})</Text>
            </View>
          ))}

          {vbmapp && <Profile p={p} />}
        </Section>

        {vbmapp && (
          <>
        <Section title="6. BARREIRAS À APRENDIZAGEM">
          <P>{T.BARRIERS}</P>
          <P>{T.NOT_IN_THIS_STAGE}</P>
        </Section>
        <Section title="7. TRANSIÇÃO">
          <P>{T.TRANSITION}</P>
          <P>{T.NOT_IN_THIS_STAGE}</P>
        </Section>
          </>
        )}

        <Conclusion p={p} />

        <Section title={`${vbmapp ? 9 : 7}. SUGESTÕES DE ENCAMINHAMENTOS`}>
          <P>{T.REFERRALS_INTRO}</P>
          <P lead="Terapias da clínica indicadas:">{p.referrals.length === 0 ? "nenhuma nesta avaliação." : ""}</P>
          {p.referrals.map((r) => (
            <P key={r.name} lead={`${r.name}:`}>
              {r.text}
            </P>
          ))}
          <P lead="Encaminhamentos complementares:">{T.COMPLEMENTARY_REFERRAL}</P>
        </Section>

        <Section title={`${vbmapp ? 10 : 8}. REFERÊNCIAS E FECHO`}>
          <P>{T.CONFIDENTIALITY_CLOSING}</P>
          <P lead="Referências:">{references.join(" ")}</P>
        </Section>
        {/* A validade é o último parágrafo (art. 17) e não se separa da assinatura. */}
        <View wrap={false}>
          <P>{T.VALIDITY}</P>
          <Text style={{ marginTop: 8 }}>{p.signedPlaceAndDate}</Text>
          <View style={styles.signature}>
            <Text style={styles.bold}>{p.signerName}</Text>
            <Text>{p.signerCouncil}</Text>
          </View>
        </View>

        <Footer clinic={p.clinic} label="" />
      </Page>

      {p.includePlan && <Plan p={p} />}

      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>PROTOCOLO DE ENTREGA</Text>
        <P>
          Declaro que recebi, em entrevista devolutiva, o Relatório Psicológico de {p.patientName}, emitido por {p.signerName} (
          {p.signerCouncil}), e que fui orientado(a) sobre o seu conteúdo e sobre o dever de sigilo (Resolução CFP nº 06/2019,
          arts. 16 e 18).
        </P>
        {["Nome de quem recebe", "Documento (CPF ou RG)", "Parentesco ou vínculo", "Data da entrega"].map((field) => (
          <Text key={field} style={{ marginTop: 20 }}>
            {field}: ________________________________________________
          </Text>
        ))}
        <View style={styles.signature}>
          <Text>Assinatura do responsável</Text>
        </View>
        <View style={styles.signature}>
          <Text>Assinatura da psicóloga</Text>
        </View>
        <Footer clinic={p.clinic} label="Protocolo · " rubricAll />
      </Page>
    </Document>
  );
}
