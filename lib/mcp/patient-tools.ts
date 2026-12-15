// Tools do MCP sobre UM paciente. Todas somente leitura, sem dados sensíveis.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { OPEN_DRAFT_STATUSES } from "@/lib/status-sets";
import { getPendingPatients } from "@/lib/patient-stage";
import {
  ageLabel,
  appointmentStatusLabel,
  daysSince,
  fmtD,
  fmtDT,
  fmtMoney,
  patientStatusLabel,
  stageLabel,
  waitLabel,
} from "./format";
import { loadPatientFacts, resolvePatient, type Db, type PatientFacts } from "./patient-facts";
import { patientNameArg, readTool } from "./register";

/** Resolve o nome e carrega os fatos, ou devolve a mensagem para o Gemini perguntar qual paciente. */
async function withPatient(db: Db, name: string, render: (f: PatientFacts) => string): Promise<string> {
  const r = await resolvePatient(db, name);
  if ("message" in r) return r.message;
  return render(await loadPatientFacts(db, r.patient.id));
}

function planoLinha(f: PatientFacts): string {
  const conv = f.insurance.find((i) => !i.is_private && i.insurer);
  if (conv) return `Convênio ${conv.insurer}${conv.plan_name ? ` (${conv.plan_name})` : ""}`;
  if (f.insurance.some((i) => i.is_private)) return "Particular";
  return "Não informado (sem convênio nem marcação de particular)";
}

function guiaLinha(a: PatientFacts["authorizations"][number]): string {
  const saldo = a.sessions_authorized - a.sessions_used;
  return `${a.status === "ativa" ? "ativa" : a.status}: ${a.sessions_used}/${a.sessions_authorized} sessões usadas (saldo ${saldo}), válida de ${fmtD(a.valid_from)} a ${fmtD(a.valid_to)}${a.insurer ? `, ${a.insurer}` : ""}`;
}

export function registerPatientTools(server: McpServer): void {
  const db = createAdminClient();

  readTool(
    server,
    "clinica_buscar_paciente",
    "Buscar paciente",
    `Ficha resumida de um paciente pelo nome: situação, idade, plano, fase do atendimento, próximo passo, próxima sessão e responsável.
Use para "Quem é a Ana?", "Resumo do Pedro". Para perguntas específicas prefira as tools dedicadas (plano e terapias, datas, fase, autorização, responsável).`,
    { nome: patientNameArg },
    ({ nome }) =>
      withPatient(db, nome, (f) => {
        const prox = f.upcoming[0];
        return [
          `# ${f.patient.full_name}`,
          `- Situação: ${patientStatusLabel(f.patient.status)} · ${ageLabel(f.patient.birth_date)}`,
          `- Plano: ${planoLinha(f)}`,
          `- Fase: ${stageLabel(f.stage)}`,
          `- Próximo passo: ${f.journey.label}${f.journey.detail ? ` — ${f.journey.detail}` : ""}`,
          `- Próxima sessão: ${prox ? `${fmtDT(prox.starts_at)} (${prox.discipline}${prox.therapist ? `, ${prox.therapist}` : ""})` : "nenhuma agendada"}`,
          `- Responsável: ${f.guardians.map((g) => g.full_name + (g.relationship ? ` (${g.relationship})` : "")).join(", ") || "não cadastrado"}`,
        ].join("\n");
      }),
  );

  readTool(
    server,
    "clinica_responsavel_do_paciente",
    "Responsável do paciente",
    `Quem é o responsável (pai, mãe, tutor) de um paciente: nome, parentesco, se é o responsável financeiro e/ou contato de emergência, e se usa o portal da família.
NÃO devolve telefone, e-mail, CPF ou RG. Use para "Quem é o responsável do João?".`,
    { nome: patientNameArg },
    ({ nome }) =>
      withPatient(db, nome, (f) => {
        if (f.guardians.length === 0) return `${f.patient.full_name} não tem responsável cadastrado.`;
        const linhas = f.guardians.map(
          (g) =>
            `- ${g.full_name}${g.relationship ? ` (${g.relationship})` : ""}${g.is_financial ? " · responsável financeiro" : ""}${g.is_emergency_contact ? " · contato de emergência" : ""} · portal da família: ${g.portal_enabled ? "ativo" : "não ativo"}`,
        );
        return `# Responsáveis de ${f.patient.full_name}\n${linhas.join("\n")}`;
      }),
  );

  readTool(
    server,
    "clinica_datas_do_paciente",
    "Datas do paciente",
    `Marcos e datas de um paciente: nascimento e idade, 1º contato, avaliação (agendada/realizada), contrato enviado/assinado, 1ª sessão, última sessão, próxima sessão, vigência da guia, e há quantos dias está cadastrado.
Use para "Quando foi a avaliação da Maria?", "Quando começou a terapia?", "Quando vence a guia?".`,
    { nome: patientNameArg },
    ({ nome }) =>
      withPatient(db, nome, (f) => {
        const p = f.patient;
        const evals = f.evaluations.map((e) => `${fmtDT(e.starts_at)} — ${appointmentStatusLabel(e.status)}${e.therapist ? ` (${e.therapist})` : ""}`);
        const guia = f.authorizations.find((a) => a.status === "ativa");
        const prox = f.upcoming[0];
        const dias = daysSince(p.created_at);
        return [
          `# Datas de ${p.full_name}`,
          `- Nascimento: ${fmtD(p.birth_date)} (${ageLabel(p.birth_date)})`,
          `- Cadastrado em: ${fmtD(p.created_at)}${dias != null ? ` (há ${dias} dias)` : ""}`,
          `- 1º contato: ${fmtD(p.first_contact_at)}`,
          `- Avaliação: ${evals.length ? evals.join("; ") : "nenhuma agendada"}${p.evaluated_at ? ` · concluída em ${fmtD(p.evaluated_at)}` : ""}`,
          `- Contrato: enviado ${fmtD(p.contract_sent_at)} · assinado ${fmtD(p.contract_signed_at)}`,
          `- 1ª sessão: ${fmtD(p.first_session_at)}`,
          `- Última sessão realizada: ${f.lastDone ? `${fmtDT(f.lastDone.starts_at)} (${f.lastDone.discipline})` : "nenhuma"}`,
          `- Próxima sessão: ${prox ? fmtDT(prox.starts_at) : "nenhuma agendada"}`,
          `- Guia vigente: ${guia ? `${fmtD(guia.valid_from)} a ${fmtD(guia.valid_to)}` : "sem guia ativa"}`,
        ].join("\n");
      }),
  );

  readTool(
    server,
    "clinica_fase_do_paciente",
    "Fase e próximo passo do paciente",
    `Em que fase do atendimento o paciente está (interessado → avaliação agendada → avaliado → plano autorizado → em atendimento) e qual é o PRÓXIMO PASSO pendente (ex.: "Guia enviada — aguardando o plano autorizar").
Use para "Em que fase está o Lucas?" e "Qual o próximo passo da Maria?". Sem nome, lista os pacientes TRAVADOS há N dias no cadastro.`,
    {
      nome: patientNameArg.optional(),
      travados_ha_dias: z.number().int().min(1).max(365).default(7).describe("Só sem 'nome': lista quem está parado no cadastro há pelo menos N dias."),
      limite: z.number().int().min(1).max(50).default(20).describe("Só sem 'nome': máximo de pacientes na lista."),
    },
    async ({ nome, travados_ha_dias, limite }) => {
      if (nome) {
        return withPatient(db, nome, (f) =>
          [
            `# ${f.patient.full_name}`,
            `- Fase: ${stageLabel(f.stage)}`,
            `- Situação do cadastro: ${patientStatusLabel(f.patient.status)}`,
            `- Próximo passo: ${f.journey.label}${f.journey.detail ? ` — ${f.journey.detail}` : ""}${f.journey.ctaLabel ? `\n- Ação da clínica: ${f.journey.ctaLabel}` : ""}`,
          ].join("\n"),
        );
      }
      const lista = await getPendingPatients(db, travados_ha_dias, { includeStage4: true, includePipelineDrafts: true });
      if (lista.length === 0) return `Nenhum paciente parado no cadastro há ${travados_ha_dias} dias ou mais.`;
      const linhas = lista.slice(0, limite).map((p) => `- ${p.full_name} — ${stageLabel(p.stage)}, parado há ${p.daysSinceCreated} dias (${patientStatusLabel(p.status)})`);
      return `# Pacientes parados há ${travados_ha_dias}+ dias (${lista.length})\n${linhas.join("\n")}${lista.length > limite ? `\n_Mostrando ${limite} de ${lista.length}._` : ""}`;
    },
  );

  readTool(
    server,
    "clinica_plano_e_terapias_do_paciente",
    "Plano e terapias do paciente",
    `Qual é o plano do paciente e quais terapias ele faz: convênio ou particular; plano mensal particular contratado; terapias com terapeuta e horário; guia vigente (sessões usadas/saldo/validade); PTS (plano terapêutico).
Use para "Qual o plano da Ana?", "Que terapias o Pedro faz e com quem?". Não devolve número de carteirinha.`,
    { nome: patientNameArg },
    ({ nome }) =>
      withPatient(db, nome, (f) => {
        const sessoes = f.upcoming.filter((u) => !u.is_evaluation);
        const porTerapia = new Map<string, { terapeuta: string | null; horarios: string[] }>();
        for (const s of sessoes) {
          const e = porTerapia.get(s.discipline) ?? { terapeuta: s.therapist, horarios: [] };
          if (e.horarios.length < 3) e.horarios.push(fmtDT(s.starts_at));
          porTerapia.set(s.discipline, e);
        }
        const terapias = [...porTerapia.entries()].map(([d, v]) => `- ${d}${v.terapeuta ? ` com ${v.terapeuta}` : ""} — próximas: ${v.horarios.join(", ")}`);
        const esp = f.patient.private_specialties?.length ? `\n- Especialidades particulares contratadas: ${f.patient.private_specialties.join(", ")}` : "";
        const c = f.contract as Record<string, unknown> | null;
        const contrato = c
          ? `\n- Plano particular: ${String(c.plan_type ?? "—")} (${String(c.status ?? "—")}), ${c.sessions_per_month ?? "—"} sessões/mês, mensalidade ${fmtMoney(c.monthly_fee as number | null)}${c.desconto_pct ? `, desconto de pontualidade ${c.desconto_pct}%` : ""}, desde ${fmtD(c.start_date as string)}`
          : "";
        const guia = f.authorizations.find((a) => a.status === "ativa");
        const pts = f.plan
          ? `${f.plan.approved_at ? `aprovado em ${fmtD(f.plan.approved_at)}` : "em rascunho"}${f.plan.review_due_at ? `, revisão prevista ${fmtD(f.plan.review_due_at)}` : ""}`
          : "ainda não criado";
        return [
          `# Plano e terapias de ${f.patient.full_name}`,
          `- Plano: ${planoLinha(f)}${contrato}${esp}`,
          `- Guia vigente: ${guia ? guiaLinha(guia) : "sem guia ativa"}`,
          `- PTS: ${pts}`,
          `## Terapias (pelas sessões futuras agendadas)`,
          terapias.length ? terapias.join("\n") : "- Nenhuma sessão futura agendada.",
        ].join("\n");
      }),
  );

  readTool(
    server,
    "clinica_status_autorizacao",
    "Status da autorização do plano",
    `Situação do processo de autorização de um paciente de convênio: guia enviada, autorizada, negada, pediu mais documentos, dispensada (particular) e a guia ativa (sessões, validade).
Use para "A guia do paciente X já foi autorizada?".`,
    { nome: patientNameArg },
    ({ nome }) =>
      withPatient(db, nome, (f) => {
        // Regra 3 (AGENTS.md): havendo processo oficial, o rascunho redundante não conta — usa o mais avançado.
        const d = f.drafts.find((x) => x.plan_authorized_at || x.authorization_waived || x.scheduling_enabled_at) ?? f.drafts[0];
        let etapa = "Sem processo de autorização aberto.";
        if (d) {
          if (d.authorization_waived) etapa = "Dispensada (atendimento particular, sem guia).";
          else if (d.plan_denied_at) etapa = `NEGADA pelo plano em ${fmtD(d.plan_denied_at)}.`;
          else if (d.plan_authorized_at) etapa = `AUTORIZADA em ${fmtD(d.plan_authorized_at)}${d.scheduling_enabled_at ? "; agendamento liberado." : "."}`;
          else if (d.plan_more_docs_at) etapa = `O plano pediu mais documentos (desde ${fmtD(d.plan_more_docs_at)}).`;
          else if (d.guide_sent_at) etapa = `Guia enviada ao plano em ${fmtD(d.guide_sent_at)} (esperando há ${waitLabel(d.guide_sent_at)}); ainda sem resposta.`;
          else etapa = `Aguardando o envio da guia ao plano (cadastro iniciado há ${waitLabel(d.created_at)}).`;
        }
        const guia = f.authorizations.find((a) => a.status === "ativa");
        return [
          `# Autorização de ${f.patient.full_name}`,
          `- Processo: ${etapa}`,
          `- Guia ativa: ${guia ? guiaLinha(guia) : "nenhuma"}`,
          `- Próximo passo: ${f.journey.label}`,
        ].join("\n");
      }),
  );

  readTool(
    server,
    "clinica_tempo_de_espera",
    "Tempo de espera de pacientes/famílias",
    `Há quanto tempo uma família está esperando: mensagem recebida sem resposta no WhatsApp, cadastro/guia aguardando validação.
Com 'nome', mostra a espera daquele paciente; sem nome, lista quem espera há mais tempo (fila ordenada). Use para "Quanto tempo aquele paciente que mandou mensagem está esperando?".`,
    {
      nome: patientNameArg.optional(),
      limite: z.number().int().min(1).max(30).default(10).describe("Máximo de itens do ranking (sem 'nome')."),
    },
    async ({ nome, limite }) => {
      let patientId: string | null = null;
      let titulo = "Quem está esperando há mais tempo";
      if (nome) {
        const r = await resolvePatient(db, nome);
        if ("message" in r) return r.message;
        patientId = r.patient.id;
        titulo = `Espera de ${r.patient.full_name}`;
      }

      let convQ = db
        .from("conversation_attendances")
        .select("last_inbound_at, last_outbound_at, opened_at, patient_id, twilio_conversations(contact_name), patients(full_name)")
        .eq("clinic_id", DEV_CLINIC_ID)
        .is("closed_at", null)
        .not("last_inbound_at", "is", null);
      let draftQ = db
        .from("registration_drafts")
        .select("status, created_at, last_file_at, guide_sent_at, patient_id, patients(full_name)")
        .eq("clinic_id", DEV_CLINIC_ID)
        .in("status", [...OPEN_DRAFT_STATUSES]);
      if (patientId) {
        convQ = convQ.eq("patient_id", patientId);
        draftQ = draftQ.eq("patient_id", patientId);
      }
      const [conv, drafts] = await Promise.all([convQ.order("last_inbound_at").limit(200), draftQ.order("created_at").limit(200)]);

      type Item = { quem: string; desde: string; o_que: string };
      const itens: Item[] = [];
      const nameOf = (r: Record<string, unknown>): string => {
        const p = r.patients as { full_name: string } | { full_name: string }[] | null;
        const t = r.twilio_conversations as { contact_name: string | null } | { contact_name: string | null }[] | null;
        const pn = Array.isArray(p) ? p[0]?.full_name : p?.full_name;
        const tn = Array.isArray(t) ? t[0]?.contact_name : t?.contact_name;
        return pn ?? tn ?? "Contato sem cadastro";
      };
      for (const r of (conv.data ?? []) as unknown as Record<string, unknown>[]) {
        const inb = r.last_inbound_at as string;
        const out = r.last_outbound_at as string | null;
        if (out && out >= inb) continue; // já respondida
        itens.push({ quem: nameOf(r), desde: inb, o_que: "mandou mensagem no WhatsApp e ainda não foi respondido" });
      }
      for (const r of (drafts.data ?? []) as unknown as Record<string, unknown>[]) {
        const desde = (r.guide_sent_at as string | null) ?? (r.created_at as string);
        itens.push({
          quem: nameOf(r),
          desde,
          o_que: r.guide_sent_at ? "guia enviada ao plano, aguardando autorização" : "cadastro/documentos aguardando validação da clínica",
        });
      }
      if (itens.length === 0) return patientId ? `${titulo}: nada pendente — sem mensagem sem resposta e sem cadastro aguardando.` : "Ninguém esperando agora.";
      itens.sort((a, b) => a.desde.localeCompare(b.desde));
      const linhas = itens.slice(0, limite).map((i) => `- ${i.quem}: ${i.o_que} — há ${waitLabel(i.desde)} (desde ${fmtDT(i.desde)})`);
      return `# ${titulo}\n${linhas.join("\n")}${itens.length > limite ? `\n_Mostrando ${limite} de ${itens.length}._` : ""}`;
    },
  );
}
