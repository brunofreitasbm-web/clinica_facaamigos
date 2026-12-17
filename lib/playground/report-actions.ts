"use server";

import { randomUUID } from "node:crypto";
import { renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import { generateDeepSeekChatResponse } from "@/lib/deepseek";
import { PlaygroundReportDocument } from "@/lib/playground-report-pdf";
import { loadReportData } from "./report-data";
import { INSTRUMENT, METHOD_NAME } from "./report-protocol-texts";
import { fmt, suggestReferrals } from "./report-pure";
import { nextReportVersion } from "./report-version-pure";
import {
  buildReportPrompt,
  parseReportAi,
  redactNames,
  replacePlaygroundMention,
  REPORT_SYSTEM_PROMPT,
  type ReportDraft,
} from "./report-draft-pure";

type Result<T> = ({ success: true } & T) | { success: false; error: string };

/**
 * Quem emite: supervisor, gestor ou terapeuta avaliador. Depois do portão de
 * papel, tudo roda com o client admin (o terapeuta avaliador não passa pela RLS
 * de relatório/documento), então o papel é checado aqui, no servidor.
 */
async function gateAndLoad(seriesId: string) {
  const gate = await requireStaff(["supervisor", "terapeuta"]);
  if (!gate.ok) return { ok: false as const, error: gate.error };
  if (gate.role === "terapeuta") {
    const session = await createClient();
    const { data: me } = await session.from("profiles").select("is_evaluator").eq("id", gate.userId).maybeSingle();
    if (!me?.is_evaluator) return { ok: false as const, error: "Apenas o terapeuta avaliador ou a supervisão emite este relatório." };
  }
  const supabase = createAdminClient();
  const data = await loadReportData(supabase, seriesId);
  if (!data.ok) return { ok: false as const, error: data.error };
  return { ok: true as const, supabase, data, userId: gate.userId, role: gate.role };
}

export async function draftPlaygroundReport(seriesId: string): Promise<Result<{ draft: ReportDraft; notice: string | null }>> {
  const loaded = await gateAndLoad(seriesId);
  if (!loaded.ok) return { success: false, error: loaded.error };
  const { data } = loaded;

  const evaluated = [
    ...data.results.map((r) => ({
      key: r.text.key,
      label: r.text.label,
      average: r.average,
      classification: r.classification,
      recommendation: r.text.recommendation,
      goal: r.text.goal,
    })),
    ...data.others.flatMap((o) =>
      o.results.map((r) => ({ ...r, label: `${o.text.label} · ${r.label}`, recommendation: undefined })),
    ),
  ].filter((r) => r.average !== null);
  // Vai só o primeiro nome da criança; sobrenomes e responsáveis são ocultados.
  const hidden = [data.patientName.split(" ").slice(1).join(" "), ...data.guardianNames];
  const clean = (value: string) => redactNames(value, hidden);
  const ai = await generateDeepSeekChatResponse({
    feature: "relatorio_playground",
    jsonMode: true,
    temperature: 1,
    systemInstruction: REPORT_SYSTEM_PROMPT,
    prompt: buildReportPrompt({
      crianca: data.patientName.split(" ")[0],
      anamnese: data.anamnesis
        ? clean(JSON.stringify({ ficha: data.anamnesis.structured, texto: data.anamnesis.free_text }))
        : "não realizada na clínica: diga isso na demanda e use só as observações",
      observacoesDasVisitas: data.observations.map((o) => clean(o.text)),
      dominios: evaluated.map((r) => ({
        chave: r.key,
        nome: r.label,
        classificacao: r.classification,
        semTexto: !r.recommendation,
        itens: data.domains
          .filter((d) => d.key === r.key)
          .flatMap((d) => d.items.map((i) => `${i.scoreLabel}: ${i.description}`)),
      })),
    }),
  });
  const text = ai.success && ai.text ? parseReportAi(ai.text) : null;

  return {
    success: true,
    notice:
      [
        !text && "A redação automática não respondeu. Escreva os textos abaixo ou recarregue a página e tente de novo.",
        data.omitted.length > 0 && `Fora do relatório, por falta de texto cadastrado: ${data.omitted.join(", ")}.`,
      ]
        .filter(Boolean)
        .join(" ") || null,
    draft: {
      requester: data.guardianNames[0] ?? "",
      purpose: data.previous || data.others.some((o) => o.previous)
        ? "Apresentar à família a evolução e revisar o plano de intervenção."
        : "Apresentar à família a avaliação inicial e orientar o plano de intervenção.",
      demand: text?.demand ?? "",
      domains: evaluated.map((r) => ({
        key: r.key,
        label: `${r.label} · ${fmt(r.average!)} de 5 · ${r.classification}`,
        detail: text?.details[r.key] ?? "",
        recommendation: r.recommendation ? null : (text?.recommendations[r.key] ?? ""),
        goal: r.goal ? null : (text?.goals[r.key] ?? ""),
      })),
      observations: data.observations,
      family: text?.family ?? { done: "", developing: "", toLearn: "" },
      referrals: suggestReferrals(evaluated.map((r) => ({ average: r.average, text: r }))).map((r) => ({
        name: r.name,
        include: true,
        text: `indicada pelo repertório de ${r.reasons.map((x) => `${x.text.label} (${fmt(x.average!)} de 5)`).join(", ")}. Foco do atendimento na clínica: ${r.focus}.`,
      })),
      includePlan: true,
    },
  };
}

/** Texto vindo do navegador: só string, com limite, sem a palavra Playground. */
const clip = (v: unknown) => replacePlaygroundMention(typeof v === "string" ? v.trim().slice(0, 4000) : "");

export async function emitPlaygroundReport(seriesId: string, draft: ReportDraft): Promise<Result<{ documentId: string }>> {
  if (!clip(draft?.demand)) return { success: false, error: "Falta a descrição da demanda. Preencha e emita de novo." };
  const family: [string, string][] = [
    ["O que já faz", clip(draft.family?.done)],
    ["O que está em desenvolvimento", clip(draft.family?.developing)],
    ["O que precisa aprender", clip(draft.family?.toLearn)],
  ];
  if (family.some(([, value]) => !value)) {
    return { success: false, error: "Falta o quadro para a família. Preencha os três campos e emita de novo." };
  }

  // Os números são relidos do banco: do navegador vêm só os textos revisados.
  const loaded = await gateAndLoad(seriesId);
  if (!loaded.ok) return { success: false, error: loaded.error };
  const { data, supabase, userId, role } = loaded;

  const byKey = (field: "detail" | "recommendation" | "goal") =>
    Object.fromEntries((draft.domains ?? []).map((d) => [d.key, clip(d[field])]).filter(([, v]) => v));
  const issued = new Intl.DateTimeFormat("pt-BR", {
    timeZone: CLINIC_TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  let pdf: Buffer;
  try {
    pdf = await renderToBuffer(
      PlaygroundReportDocument({
        clinic: data.clinic,
        patientName: data.patientName,
        identification: [
          ["Nome da pessoa atendida", data.patientName],
          ["Data de nascimento", data.birthDate],
          ["Responsável", data.guardianNames[0] ?? "não informado"],
          ["Solicitante", clip(draft.requester) || "não informado"],
          ["Finalidade", clip(draft.purpose) || "não informada"],
          [
            "Instrumento de avaliação",
            [data.results.length > 0 && INSTRUMENT, ...data.others.map((o) => o.text.instrument)].filter(Boolean).join(" "),
          ],
          ["Período de avaliação", data.period],
          ["Autora", `${data.signerName} — ${data.signerCrp}`],
          ["Local", `${METHOD_NAME}, ${data.place}`],
          ["Equipe multiprofissional", `${data.signerName} (responsável); ${data.team}.`],
        ],
        demand: clip(draft.demand),
        periodAndPlace: data.sessions.sentence,
        sessionFormat: "Formato das sessões: individual.",
        encounters: data.sessions.count,
        methodPlace: data.place,
        sessionsCount: data.sessionsCount,
        results: data.results,
        others: data.others,
        details: byKey("detail"),
        recommendations: byKey("recommendation"),
        goals: byKey("goal"),
        // Observação apagada na revisão sai do documento.
        observations: data.observations
          .map((o, i) => ({ byline: o.byline, text: clip(draft.observations?.[i]?.text) }))
          .filter((o) => o.text),
        familySummary: family,
        referrals: (draft.referrals ?? []).filter((r) => r.include).map((r) => ({ name: clip(r.name), text: clip(r.text) })),
        signedPlaceAndDate: `${data.clinic.cidade ?? "Belém"}/PA, ${issued}.`,
        signerName: data.signerName,
        signerCouncil: `Psicóloga — ${data.signerCrp}`,
        includePlan: draft.includePlan === true,
        previous: data.previous,
      }),
    );
  } catch (err) {
    console.error("relatorio_playground: falha ao gerar PDF", err);
    return { success: false, error: "Não foi possível gerar o PDF. Tente de novo." };
  }

  const documentId = randomUUID();
  const storagePath = `${data.patientId}/${documentId}/relatorio-psicologico.pdf`;
  const { error: insertError } = await supabase.from("documents").insert({
    id: documentId,
    patient_id: data.patientId,
    category: "relatorio_playground",
    storage_path: storagePath,
    uploaded_by: userId,
    shared_with_family: false,
  });
  if (insertError) return { success: false, error: "Não foi possível anexar o relatório ao prontuário. Tente de novo." };

  const admin = createAdminClient();
  const { error: uploadError } = await admin.storage
    .from(CLINIC_DOCUMENTS_BUCKET)
    .upload(storagePath, pdf, { contentType: "application/pdf", upsert: false });
  if (uploadError) {
    await admin.from("documents").delete().eq("id", documentId);
    return { success: false, error: "Não foi possível salvar o PDF gerado. Tente de novo." };
  }
  // Log de quem emitiu e com qual função; falhar aqui não desfaz o PDF já salvo.
  const { data: issuer } = await admin.from("profiles").select("full_name, clinic_id").eq("id", userId).maybeSingle();
  // Próxima versão da criança. A unicidade no banco barra duas emissões ao mesmo
  // tempo: quem perde a corrida relê o número e tenta de novo.
  let logError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: last } = await admin
      .from("report_emissions")
      .select("version")
      .eq("patient_id", data.patientId)
      .eq("kind", "relatorio_playground")
      .not("version", "is", null)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await admin.from("report_emissions").insert({
      // service_role não tem sessão: a clínica vem do perfil de quem emitiu, nunca do cliente.
      clinic_id: issuer?.clinic_id,
      patient_id: data.patientId,
      document_id: documentId,
      playground_series_id: seriesId,
      version: nextReportVersion(last?.version),
      issued_by: userId,
      issued_by_name: issuer?.full_name ?? "Usuário",
      issued_by_role: role,
    });
    logError = error;
    if (!error || error.code !== "23505") break;
  }
  if (logError) console.error("relatorio_playground: falha ao registrar emissão", logError);
  return { success: true, documentId };
}
