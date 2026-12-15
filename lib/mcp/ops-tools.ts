// Tools do MCP sobre a operação da clínica (agenda, guias, KPIs, pendências, equipe, FAQ). Somente leitura.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { OPEN_DRAFT_STATUSES } from "@/lib/status-sets";
import { computeVariation } from "@/lib/kpi-variation";
import {
  addDaysYmd,
  appointmentStatusLabel,
  dayStartIso,
  fmtD,
  fmtDT,
  fmtMoney,
  nameMatches,
  todayYmd,
  waitLabel,
} from "./format";
import { normalizeSearchText } from "./text";
import { readTool } from "./register";

type Row = Record<string, unknown>;
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const ymdArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use aaaa-mm-dd");

/** Primeiro e último dia do mês (aaaa-mm-dd) de uma data, e do mês anterior. */
function monthRange(ymd: string): { start: string; next: string } {
  const [y, m] = ymd.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { start, next: `${ny}-${String(nm).padStart(2, "0")}-01` };
}

export function registerOpsTools(server: McpServer): void {
  const db = createAdminClient();

  async function therapistIdsByName(term: string): Promise<{ id: string; full_name: string }[]> {
    const { data } = await db.from("profiles").select("id, full_name").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).in("role", ["terapeuta", "supervisor"]);
    return (data ?? []).filter((p) => nameMatches(p.full_name, term));
  }

  readTool(
    server,
    "clinica_buscar_faq",
    "Perguntas frequentes da clínica",
    `Procura na base de perguntas frequentes oficial da clínica (endereço, horários, convênios, planos e valores, política de faltas, como começa o atendimento, terapias oferecidas).
Use para dúvidas gerais da clínica, não sobre um paciente. Ex.: "Qual o endereço?", "Atendem IASEP?", "Como funciona a política de faltas?".`,
    { pergunta: z.string().min(2).max(200).describe("Assunto ou pergunta. Ex.: 'horário de funcionamento'.") },
    async ({ pergunta }) => {
      const { data } = await db.from("clinic_faq").select("question, answer, category, keywords").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("sort_order");
      const words = normalizeSearchText(pergunta).split(/\s+/).filter((w) => w.length > 2);
      const scored = (data ?? [])
        .map((f) => {
          const q = normalizeSearchText(`${f.question} ${(f.keywords ?? []).join(" ")}`);
          const a = normalizeSearchText(f.answer);
          return { f, score: words.reduce((s, w) => s + (q.includes(w) ? 3 : 0) + (a.includes(w) ? 1 : 0), 0) };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 4);
      if (scored.length === 0) return `Não achei nada na base de perguntas frequentes sobre "${pergunta}". Diga ao usuário que a informação não está cadastrada.`;
      return scored.map(({ f }) => `**${f.question}** (${f.category ?? "geral"})\n${f.answer}`).join("\n\n");
    },
  );

  readTool(
    server,
    "clinica_agenda_do_dia",
    "Agenda do dia",
    `Sessões agendadas em um dia: horário, paciente, terapia, terapeuta, sala e situação (confirmada, realizada, falta...).
Use para "Quem atende hoje?", "Agenda da Ana amanhã", "Quantas sessões temos na terça?". Sem data usa hoje.`,
    {
      data: ymdArg.optional().describe("Dia no formato aaaa-mm-dd. Padrão: hoje."),
      terapeuta: z.string().min(2).max(80).optional().describe("Filtra por terapeuta (nome parcial)."),
      limite: z.number().int().min(1).max(100).default(60),
    },
    async ({ data, terapeuta, limite }) => {
      const dia = data ?? todayYmd();
      let q = db
        .from("appointments")
        .select("starts_at, status, discipline, is_evaluation, patient:patients!inner(full_name, clinic_id), therapist:profiles!therapist_id(full_name), room:rooms(name)")
        .eq("patient.clinic_id", DEV_CLINIC_ID)
        .gte("starts_at", dayStartIso(dia))
        .lt("starts_at", dayStartIso(addDaysYmd(dia, 1)))
        .order("starts_at");
      if (terapeuta) {
        const ids = await therapistIdsByName(terapeuta);
        if (ids.length === 0) return `Nenhum terapeuta encontrado com "${terapeuta}".`;
        q = q.in("therapist_id", ids.map((i) => i.id));
      }
      const { data: rows, error } = await q;
      if (error) throw new Error(error.message);
      const list = (rows ?? []) as unknown as Row[];
      if (list.length === 0) return `Nenhuma sessão em ${fmtD(dia)}${terapeuta ? ` para ${terapeuta}` : ""}.`;
      const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      const linhas = list.slice(0, limite).map((r) => {
        const p = one(r.patient as { full_name: string } | { full_name: string }[])?.full_name ?? "—";
        const t = one(r.therapist as { full_name: string } | { full_name: string }[] | null)?.full_name ?? "sem terapeuta";
        const sala = one(r.room as { name: string } | { name: string }[] | null)?.name;
        return `- ${hora(r.starts_at as string)} · ${p} · ${r.is_evaluation ? "Avaliação · " : ""}${r.discipline} · ${t}${sala ? ` · ${sala}` : ""} · ${appointmentStatusLabel(r.status as string)}`;
      });
      return `# Agenda de ${fmtD(dia)} (${list.length} sessões)\n${linhas.join("\n")}${list.length > limite ? `\n_Mostrando ${limite} de ${list.length}._` : ""}`;
    },
  );

  readTool(
    server,
    "clinica_guias_a_vencer",
    "Guias a vencer ou com poucas sessões",
    `Guias de convênio ativas que vencem em breve ou estão acabando, com paciente, plano, validade e saldo de sessões. Mais urgentes primeiro.
Use para "Quais guias vencem em 30 dias?", "Quem está com poucas sessões na guia?".`,
    {
      vence_em_dias: z.number().int().min(1).max(365).default(30).describe("Vence nos próximos N dias."),
      saldo_ate: z.number().int().min(0).max(100).optional().describe("Inclui também guias com saldo de sessões menor ou igual a este número."),
      limite: z.number().int().min(1).max(100).default(30),
    },
    async ({ vence_em_dias, saldo_ate, limite }) => {
      const hoje = todayYmd();
      const { data, error } = await db
        .from("authorizations")
        .select("sessions_authorized, sessions_used, valid_to, patient_insurance!inner(patients!inner(full_name, clinic_id), insurers(name))")
        .eq("status", "ativa")
        .eq("patient_insurance.patients.clinic_id", DEV_CLINIC_ID)
        .order("valid_to")
        .limit(1000);
      if (error) throw new Error(error.message);
      const limiteData = addDaysYmd(hoje, vence_em_dias);
      const itens = ((data ?? []) as unknown as Row[])
        .map((r) => {
          const pi = one(r.patient_insurance as Row | Row[]) as Row;
          const pac = one(pi.patients as { full_name: string } | { full_name: string }[])?.full_name ?? "—";
          const conv = one(pi.insurers as { name: string } | { name: string }[] | null)?.name ?? "—";
          const saldo = (r.sessions_authorized as number) - (r.sessions_used as number);
          return { pac, conv, saldo, valid_to: r.valid_to as string, usadas: r.sessions_used as number, total: r.sessions_authorized as number };
        })
        .filter((i) => i.valid_to <= limiteData || (saldo_ate != null && i.saldo <= saldo_ate));
      if (itens.length === 0) return `Nenhuma guia ativa vence em ${vence_em_dias} dias${saldo_ate != null ? ` ou tem saldo ≤ ${saldo_ate}` : ""}.`;
      const linhas = itens.slice(0, limite).map((i) => {
        const venc = i.valid_to < hoje ? `VENCIDA em ${fmtD(i.valid_to)}` : `vence em ${fmtD(i.valid_to)}`;
        return `- ${i.pac} (${i.conv}): ${venc} · ${i.usadas}/${i.total} sessões usadas (saldo ${i.saldo})`;
      });
      return `# Guias a vencer (${itens.length})\n${linhas.join("\n")}${itens.length > limite ? `\n_Mostrando ${limite} de ${itens.length}._` : ""}`;
    },
  );

  readTool(
    server,
    "clinica_resumo_kpis",
    "Indicadores do mês (KPIs) com comparativo",
    `Indicadores principais da clínica no mês, SEMPRE comparados com o mês anterior: faturamento de convênio, faltas da família, NPS, pacientes ativos e sessões realizadas.
Use para "Como foi o mês?", "Faturamento vs. mês passado", "Taxa de faltas".`,
    { mes: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("Mês aaaa-mm. Padrão: mês atual.") },
    async ({ mes }) => {
      const ref = mes ? `${mes}-01` : todayYmd();
      const cur = monthRange(ref);
      const prev = monthRange(addDaysYmd(cur.start, -1));
      const iso = (ymd: string) => dayStartIso(ymd);

      const countAppts = (from: string, to: string, status: string | string[]) =>
        db
          .from("appointments")
          .select("id, patients!inner(clinic_id)", { count: "exact", head: true })
          .eq("patients.clinic_id", DEV_CLINIC_ID)
          .gte("starts_at", iso(from))
          .lt("starts_at", iso(to))
          .in("status", Array.isArray(status) ? status : [status]);
      // Soma billing_items por competência, paginando (limite de 1000 linhas por consulta).
      const sumBilling = async (from: string, to: string): Promise<number | null> => {
        let total = 0;
        for (let i = 0; i < 30; i++) {
          const { data, error } = await db
            .from("billing_items")
            .select("amount, billing_periods!inner(competence_month, insurers!inner(clinic_id))")
            .eq("billing_periods.insurers.clinic_id", DEV_CLINIC_ID)
            .gte("billing_periods.competence_month", from)
            .lt("billing_periods.competence_month", to)
            .range(i * 1000, i * 1000 + 999);
          if (error) return null;
          total += (data ?? []).reduce((acc, r) => acc + Number(r.amount ?? 0), 0);
          if (!data || data.length < 1000) return total || null;
        }
        return total;
      };
      const nps = (from: string, to: string) =>
        db.from("nps_surveys").select("score").not("score", "is", null).gte("responded_at", iso(from)).lt("responded_at", iso(to)).limit(5000);

      const [fat, fatPrev, rC, fC, rP, fP, npsC, npsP, ativos, part] = await Promise.all([
        sumBilling(cur.start, cur.next),
        sumBilling(prev.start, prev.next),
        countAppts(cur.start, cur.next, "realizada"),
        countAppts(cur.start, cur.next, "falta_familia"),
        countAppts(prev.start, prev.next, "realizada"),
        countAppts(prev.start, prev.next, "falta_familia"),
        nps(cur.start, cur.next),
        nps(prev.start, prev.next),
        db.from("patients").select("id", { count: "exact", head: true }).eq("clinic_id", DEV_CLINIC_ID).eq("status", "ativo"),
        db.from("metabase_private_revenue_kpis").select("billed_month, billed_prev_month").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
      ]);

      const rate = (f: number | null, r: number | null) => (f != null && r != null && f + r > 0 ? (f / (f + r)) * 100 : null);
      const npsScore = (rows: { score: number | null }[] | null) => {
        const s = (rows ?? []).map((x) => x.score).filter((x): x is number => x != null);
        if (s.length === 0) return null;
        return Math.round(((s.filter((x) => x >= 9).length - s.filter((x) => x <= 6).length) / s.length) * 100);
      };
      const linha = (rotulo: string, atual: number | null, ant: number | null, fmt: (n: number) => string, opts: Parameters<typeof computeVariation>[2]) => {
        const v = computeVariation(atual, ant, { reference: "mês anterior", ...opts });
        return `- ${rotulo}: ${atual == null ? "sem dados" : fmt(atual)} (${v.hasBase ? v.text : `mês anterior: ${ant == null ? "sem dados" : fmt(ant)}`})`;
      };

      const fatAtual = fat;
      const fatAnt = fatPrev;
      const txC = rate(fC.count, rC.count);
      const txP = rate(fP.count, rP.count);
      const out = [
        `# Indicadores de ${cur.start.slice(0, 7)}${cur.next > todayYmd() ? " (mês em andamento: totais parciais, comparados com o mês anterior inteiro)" : ""}`,
        linha("Faturamento de convênio (competência)", fatAtual, fatAnt, fmtMoney, { higherIsBetter: true }),
        linha("Faturamento particular (mês corrente)", part.data?.billed_month ?? null, part.data?.billed_prev_month ?? null, fmtMoney, { higherIsBetter: true }),
        linha("Sessões realizadas", rC.count, rP.count, (n) => String(n), { higherIsBetter: true }),
        linha("Faltas da família (% das sessões)", txC, txP, (n) => `${n.toFixed(1)}%`, { higherIsBetter: false, mode: "abs", unit: " p.p." }) + " · meta: até 10%",
        linha("NPS", npsScore(npsC.data), npsScore(npsP.data), (n) => String(n), { higherIsBetter: true, mode: "abs", unit: " pontos" }),
        `- Pacientes ativos agora: ${ativos.count ?? "—"} (retrato de hoje, sem série histórica)`,
      ];
      return out.join("\n");
    },
  );

  readTool(
    server,
    "clinica_pendencias",
    "Pendências da clínica agora",
    `Painel do que precisa de ação agora, com contagem: conversas do WhatsApp sem resposta, cadastros/guias aguardando, interessados do site sem atendimento e evoluções (notas de sessão) em atraso.
Use para "O que está pendente?", "O que preciso resolver hoje?".`,
    { horas_evolucao: z.number().int().min(1).max(720).default(24).describe("Evolução conta como atrasada após N horas da sessão.") },
    async ({ horas_evolucao }) => {
      const [conv, drafts, leads, atrasos] = await Promise.all([
        db.from("conversation_attendances").select("last_inbound_at, last_outbound_at").eq("clinic_id", DEV_CLINIC_ID).is("closed_at", null).not("last_inbound_at", "is", null).limit(2000),
        db.from("registration_drafts").select("guide_sent_at, plan_authorized_at, plan_denied_at, created_at").eq("clinic_id", DEV_CLINIC_ID).in("status", [...OPEN_DRAFT_STATUSES]).limit(2000),
        db.from("site_leads").select("created_at").eq("clinic_id", DEV_CLINIC_ID).is("atendido_em", null).order("created_at").limit(2000),
        db.rpc("count_overdue_session_notes", { p_hours_threshold: horas_evolucao }),
      ]);
      const semResposta = (conv.data ?? []).filter((c) => !c.last_outbound_at || c.last_outbound_at < (c.last_inbound_at as string));
      const aguardandoGuia = (drafts.data ?? []).filter((d) => d.guide_sent_at && !d.plan_authorized_at && !d.plan_denied_at).length;
      const maisAntigo = (xs: { at: string | null }[]) => xs.map((x) => x.at).filter(Boolean).sort()[0] ?? null;
      const convAntiga = maisAntigo(semResposta.map((c) => ({ at: c.last_inbound_at })));
      const leadAntigo = maisAntigo((leads.data ?? []).map((l) => ({ at: l.created_at })));
      return [
        `# Pendências agora`,
        `- Conversas do WhatsApp sem resposta: ${semResposta.length}${convAntiga ? ` (a mais antiga espera há ${waitLabel(convAntiga)})` : ""}`,
        `- Cadastros de pacientes em aberto: ${(drafts.data ?? []).length} (${aguardandoGuia} com guia enviada aguardando o plano autorizar)`,
        `- Interessados do site sem atendimento: ${(leads.data ?? []).length}${leadAntigo ? ` (o mais antigo há ${waitLabel(leadAntigo)})` : ""}`,
        `- Evoluções de sessão em atraso (> ${horas_evolucao} h): ${atrasos.data ?? "—"}`,
      ].join("\n");
    },
  );

  readTool(
    server,
    "clinica_atrasos_terapeutas",
    "Atrasos de fluxo dos terapeutas",
    `Terapeutas com trabalho atrasado: evoluções (notas de sessão) vencidas por terapeuta e paciente, e reavaliações pendentes/vencidas.
Use para "Quais terapeutas estão com evolução atrasada?", "Quem está devendo nota?".`,
    {
      horas: z.number().int().min(1).max(720).default(24).describe("Atraso mínimo, em horas após a sessão."),
      terapeuta: z.string().min(2).max(80).optional().describe("Filtra por terapeuta (nome parcial)."),
    },
    async ({ horas, terapeuta }) => {
      const [notas, reav] = await Promise.all([
        db.rpc("list_overdue_session_notes", { p_hours_threshold: horas }),
        db.from("reassessment_alerts").select("due_date, status, patients!inner(full_name, clinic_id)").eq("patients.clinic_id", DEV_CLINIC_ID).eq("status", "pendente").lte("due_date", addDaysYmd(todayYmd(), 14)).order("due_date").limit(100),
      ]);
      let rows = notas.data ?? [];
      if (terapeuta) rows = rows.filter((r) => nameMatches(r.therapist_name ?? "", terapeuta));
      const porTerapeuta = new Map<string, { n: number; maxH: number; exemplos: string[] }>();
      for (const r of rows) {
        const nome = r.therapist_name ?? "Terapeuta sem nome";
        const e = porTerapeuta.get(nome) ?? { n: 0, maxH: 0, exemplos: [] };
        const h = Math.floor((Date.now() - new Date(r.starts_at).getTime()) / 3_600_000);
        e.n += 1;
        e.maxH = Math.max(e.maxH, h);
        if (e.exemplos.length < 3) e.exemplos.push(`${r.patient_name ?? "—"} (${fmtDT(r.starts_at)})`);
        porTerapeuta.set(nome, e);
      }
      const linhas = [...porTerapeuta.entries()]
        .sort((a, b) => b[1].n - a[1].n)
        .map(([nome, e]) => `- ${nome}: ${e.n} evoluções atrasadas, a mais antiga há ${Math.floor(e.maxH / 24)} dias — ex.: ${e.exemplos.join("; ")}`);
      const reavLinhas = (reav.data ?? []).slice(0, 15).map((r) => {
        const p = one((r as unknown as Row).patients as { full_name: string } | { full_name: string }[])?.full_name ?? "—";
        return `- ${p}: reavaliação ${r.due_date < todayYmd() ? "VENCIDA" : "prevista"} em ${fmtD(r.due_date)}`;
      });
      return [
        `# Atrasos (evolução com mais de ${horas} h)`,
        linhas.length ? linhas.join("\n") : "- Nenhuma evolução atrasada.",
        `## Reavaliações pendentes (vencidas ou nos próximos 14 dias)`,
        reavLinhas.length ? reavLinhas.join("\n") : "- Nenhuma.",
      ].join("\n");
    },
  );

  readTool(
    server,
    "clinica_avaliacoes_naturalisticas",
    "Avaliações em ambiente naturalístico (Playground)",
    `Quantas avaliações em ambiente naturalístico (Playground) foram feitas: séries concluídas e em andamento e visitas realizadas, no período, comparado ao período anterior de mesmo tamanho. Pode filtrar por paciente.
Use para "Quantas avaliações naturalísticas já fizemos?", "Quantas esse mês?". Sem datas usa o mês atual.`,
    {
      de: ymdArg.optional().describe("Início aaaa-mm-dd. Padrão: 1º dia do mês atual."),
      ate: ymdArg.optional().describe("Fim aaaa-mm-dd (inclusive). Padrão: hoje."),
      nome: z.string().min(2).max(120).optional().describe("Filtra por paciente."),
    },
    async ({ de, ate, nome }) => {
      const hoje = todayYmd();
      const ini = de ?? monthRange(hoje).start;
      const fim = ate ?? hoje;
      const dias = Math.max(1, Math.round((Date.parse(`${fim}T12:00:00Z`) - Date.parse(`${ini}T12:00:00Z`)) / 86_400_000) + 1);
      const iniPrev = addDaysYmd(ini, -dias);
      const fimExcl = addDaysYmd(fim, 1);

      const series = (a: string, b: string) => {
        let q = db.from("playground_series").select("status, concluded_at, created_at, patients!inner(full_name)").eq("clinic_id", DEV_CLINIC_ID).gte("created_at", dayStartIso(a)).lt("created_at", dayStartIso(b)).limit(5000);
        if (nome) q = q.ilike("patients.full_name", `%${nome}%`);
        return q;
      };
      const visitas = (a: string, b: string) => {
        let q = db
          .from("playground_visits")
          .select("arrived_at, cancelled_at, series:playground_series!inner(clinic_id, patients!inner(full_name))")
          .eq("series.clinic_id", DEV_CLINIC_ID)
          .not("arrived_at", "is", null)
          .is("cancelled_at", null)
          .gte("arrived_at", dayStartIso(a))
          .lt("arrived_at", dayStartIso(b))
          .limit(5000);
        if (nome) q = q.ilike("series.patients.full_name", `%${nome}%`);
        return q;
      };
      const [sC, sP, vC, vP] = await Promise.all([series(ini, fimExcl), series(iniPrev, ini), visitas(ini, fimExcl), visitas(iniPrev, ini)]);
      const conc = (r: { data: { concluded_at: string | null }[] | null }) => (r.data ?? []).filter((s) => s.concluded_at).length;
      const cmp = (a: number, b: number) => computeVariation(a, b, { reference: "período anterior" });
      const sTot = (sC.data ?? []).length;
      const cv = cmp(vC.data?.length ?? 0, vP.data?.length ?? 0);
      const cs = cmp(sTot, (sP.data ?? []).length);
      return [
        `# Avaliações naturalísticas — ${fmtD(ini)} a ${fmtD(fim)}${nome ? ` — filtro "${nome}"` : ""}`,
        `- Avaliações (séries) iniciadas no período: ${sTot} (${cs.hasBase ? cs.text : `período anterior: ${(sP.data ?? []).length}`})`,
        `- Dessas, já concluídas: ${conc(sC)} · em andamento: ${sTot - conc(sC)}`,
        `- Visitas realizadas (a criança compareceu): ${vC.data?.length ?? 0} (${cv.hasBase ? cv.text : `período anterior: ${vP.data?.length ?? 0}`})`,
      ].join("\n");
    },
  );

  readTool(
    server,
    "clinica_listar_equipe",
    "Equipe de terapeutas",
    `Terapeutas e supervisores ativos, com especialidade e se fazem avaliação inicial. Sem dados pessoais. Use para "Quem são os terapeutas?", "Quem faz avaliação?".`,
    { terapeuta: z.string().min(2).max(80).optional().describe("Filtra por nome parcial.") },
    async ({ terapeuta }) => {
      const { data } = await db.from("profiles").select("full_name, role, discipline, is_evaluator, specialties(label)").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).eq("hidden_in_app", false).in("role", ["terapeuta", "supervisor"]).order("full_name");
      const rows = (data ?? []).filter((p) => !terapeuta || nameMatches(p.full_name, terapeuta));
      if (rows.length === 0) return "Nenhum terapeuta encontrado.";
      return `# Equipe (${rows.length})\n${rows
        .map((p) => {
          const esp = one((p as unknown as Row).specialties as { label: string } | { label: string }[] | null)?.label ?? p.discipline ?? "—";
          return `- ${p.full_name} — ${esp}${p.role === "supervisor" ? " · supervisão" : ""}${p.is_evaluator ? " · faz avaliação inicial" : ""}`;
        })
        .join("\n")}`;
    },
  );
}



