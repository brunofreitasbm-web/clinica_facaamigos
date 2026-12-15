// Tools de ESCRITA do MCP (fase 2): só existem no servidor do token de escrita (MCP_WRITE_TOKEN).
// Cada uma pede confirmação (prévia → confirmar=true) e grava em audit_log ANTES de alterar (falha fechada). Confirmar presença só vale para sessão comum (não avaliação/provisória/com check-in).
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { addDaysYmd, dayStartIso, fmtDT, nameMatches, todayYmd, waitLabel } from "./format";
import { resolvePatient } from "./patient-facts";
import { patientNameArg, readTool, writeTool } from "./register";

const phoneArg = z.string().min(8).max(30).describe("Telefone com DDD, só para a clínica ligar de volta. Ex.: '91 99999-0000'.");
const ymdArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use aaaa-mm-dd");

export function registerWriteTools(server: McpServer): void {
  const db = createAdminClient();

  async function audit(action: string, table: string, rowId: string, before: unknown, after: unknown) {
    const { error } = await db.from("audit_log").insert({ action, table_name: table, row_id: rowId, clinic_id: DEV_CLINIC_ID, actor_id: null, before: (before ?? null) as never, after: { via: "mcp", ...(after as object) } as never });
    if (error) throw new Error(`audit_log falhou: ${error.message}`); // falha fechada: sem registro, não grava
  }

  // Leitura de apoio: o assistente precisa achar o interessado para atualizar (sem telefone na resposta).
  readTool(
    server,
    "clinica_listar_interessados",
    "Interessados do site/WhatsApp sem atendimento",
    `Lista os interessados (leads) ainda não atendidos, do mais antigo ao mais novo: nome do responsável, idade da criança, mensagem, origem e há quanto tempo esperam. Sem telefone.
Use antes de atualizar um interessado ou para "Quem está esperando retorno?".`,
    { limite: z.number().int().min(1).max(50).default(15) },
    async ({ limite }) => {
      const { data } = await db.from("site_leads").select("responsavel_nome, crianca_idade, mensagem, origem, status, created_at").eq("clinic_id", DEV_CLINIC_ID).is("atendido_em", null).neq("status", "descartado").order("created_at").limit(limite);
      if (!data?.length) return "Nenhum interessado aguardando atendimento.";
      return `# Interessados sem atendimento (${data.length})\n${data
        .map((l) => `- ${l.responsavel_nome}${l.crianca_idade ? ` · criança: ${l.crianca_idade}` : ""} · ${l.status.replace("_", " ")} · há ${waitLabel(l.created_at)} · origem ${l.origem}${l.mensagem ? ` · "${l.mensagem.slice(0, 120)}"` : ""}`)
        .join("\n")}`;
    },
  );

  const registrar = { nome_responsavel: z.string().min(2).max(120), telefone: phoneArg, idade_crianca: z.string().max(60).optional().describe("Texto livre. Ex.: '3 anos e meio'."), mensagem: z.string().max(2000).optional().describe("O que a família pediu ou perguntou.") };
  writeTool(
    server,
    "clinica_registrar_interessado",
    "Registrar interessado",
    `Cadastra um novo interessado (lead) na fila da recepção, com origem 'assistente_ia'. Use quando alguém pedir informações e a clínica precisa retornar o contato.`,
    registrar,
    async (a) => {
      const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
      const { data: dup } = await db.from("site_leads").select("id").eq("clinic_id", DEV_CLINIC_ID).eq("telefone", a.telefone).gte("created_at", since).limit(1);
      if (dup?.length) return { error: "Já existe um interessado com esse telefone nas últimas 24 h. Use clinica_atualizar_interessado para anotar no registro existente." };
      return { preview: `Novo interessado: ${a.nome_responsavel} (tel. ${a.telefone})${a.idade_crianca ? `, criança ${a.idade_crianca}` : ""}${a.mensagem ? `. Mensagem: "${a.mensagem}"` : ""}. Entra na fila da recepção como 'novo'.` };
    },
    async (a) => {
      const id = crypto.randomUUID();
      await audit("mcp_registrar_interessado", "site_leads", id, null, { nome: a.nome_responsavel });
      const { error } = await db
        .from("site_leads")
        .insert({ id, clinic_id: DEV_CLINIC_ID, responsavel_nome: a.nome_responsavel, telefone: a.telefone, crianca_idade: a.idade_crianca ?? null, mensagem: a.mensagem ?? null, origem: "assistente_ia", status: "novo" })
      if (error) throw new Error(error.message);
      return `Interessado "${a.nome_responsavel}" registrado na fila da recepção.`;
    },
  );

  const atualizar = {
    nome_responsavel: z.string().min(2).max(120).describe("Nome do responsável do interessado (parcial). Veja clinica_listar_interessados."),
    novo_status: z.enum(["em_contato", "agendado", "descartado"]).optional().describe("Novo andamento: em_contato, agendado ou descartado."),
    observacao: z.string().min(2).max(1000).optional().describe("Anotação interna a acrescentar."),
  };
  writeTool(
    server,
    "clinica_atualizar_interessado",
    "Atualizar interessado (andamento/observação)",
    `Muda o andamento de um interessado (em contato, agendado, descartado) e/ou acrescenta uma observação interna. 'agendado' e 'descartado' encerram o atendimento do interessado na fila.`,
    atualizar,
    async (a) => {
      if (!a.novo_status && !a.observacao) return { error: "Informe novo_status e/ou observacao." };
      const { data } = await db.from("site_leads").select("id, responsavel_nome, status, observacao_interna").eq("clinic_id", DEV_CLINIC_ID).order("created_at", { ascending: false }).limit(500);
      const found = (data ?? []).filter((l) => nameMatches(l.responsavel_nome, a.nome_responsavel));
      if (found.length === 0) return { error: `Nenhum interessado com "${a.nome_responsavel}". Use clinica_listar_interessados.` };
      if (found.length > 1) return { error: `Há ${found.length} interessados com esse nome (${found.slice(0, 5).map((l) => l.responsavel_nome).join("; ")}). Peça o nome completo.` };
      const l = found[0];
      return { preview: `Interessado ${l.responsavel_nome} (hoje: ${l.status.replace("_", " ")})${a.novo_status ? ` → ${a.novo_status.replace("_", " ")}` : ""}${a.observacao ? `; anotar: "${a.observacao}"` : ""}.` };
    },
    async (a) => {
      const { data } = await db.from("site_leads").select("id, responsavel_nome, status, observacao_interna").eq("clinic_id", DEV_CLINIC_ID).order("created_at", { ascending: false }).limit(500);
      const l = (data ?? []).find((x) => nameMatches(x.responsavel_nome, a.nome_responsavel));
      if (!l) throw new Error("interessado sumiu");
      const stamp = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
      const obs = a.observacao ? [l.observacao_interna, `[${stamp} · assistente IA] ${a.observacao}`].filter(Boolean).join("\n") : l.observacao_interna;
      const patch: { observacao_interna: string | null; status?: string; atendido_em?: string } = { observacao_interna: obs };
      if (a.novo_status) {
        patch.status = a.novo_status;
        if (a.novo_status !== "em_contato") patch.atendido_em = new Date().toISOString();
      }
      await audit("mcp_atualizar_interessado", "site_leads", l.id, { status: l.status }, { status: a.novo_status ?? l.status, observacao: Boolean(a.observacao) });
      const { data: done, error } = await db.from("site_leads").update(patch).eq("id", l.id).select("id");
      if (error) throw new Error(error.message);
      if (!done?.length) throw new Error("interessado não encontrado; nada foi alterado");
      return `Interessado ${l.responsavel_nome} atualizado${a.novo_status ? ` (${a.novo_status.replace("_", " ")})` : ""}.`;
    },
  );

  const confirmar = {
    paciente: patientNameArg,
    data: ymdArg.optional().describe("Dia da sessão aaaa-mm-dd. Padrão: hoje."),
    hora: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("Horário HH:MM, obrigatório se o paciente tem mais de uma sessão a confirmar no dia."),
  };
  async function findSession(a: { paciente: string; data?: string; hora?: string }) {
    const r = await resolvePatient(db, a.paciente);
    if ("message" in r) return { error: r.message };
    const dia = a.data ?? todayYmd();
    const { data } = await db
      .from("appointments")
      .select("id, starts_at, discipline, status")
      .eq("patient_id", r.patient.id)
      .eq("status", "agendada")
      .eq("is_evaluation", false)
      .eq("is_provisional", false)
      .is("checkin_at", null)
      .gte("starts_at", dayStartIso(dia))
      .lt("starts_at", dayStartIso(addDaysYmd(dia, 1)))
      .order("starts_at");
    const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    const list = (data ?? []).filter((s) => !a.hora || hhmm(s.starts_at) === a.hora);
    if (list.length === 0) return { error: `${r.patient.full_name} não tem sessão aguardando confirmação em ${dia.split("-").reverse().join("/")}${a.hora ? ` às ${a.hora}` : ""}.` };
    if (list.length > 1) return { error: `${r.patient.full_name} tem ${list.length} sessões a confirmar nesse dia (${list.map((s) => `${hhmm(s.starts_at)} ${s.discipline}`).join("; ")}). Informe a hora.` };
    return { session: list[0], patient: r.patient };
  }
  writeTool(
    server,
    "clinica_confirmar_presenca",
    "Confirmar presença em sessão",
    `Marca como CONFIRMADA a sessão de um paciente que estava só 'agendada' (a família confirmou que vem). Não mexe em sessão já confirmada, realizada ou cancelada.`,
    confirmar,
    async (a) => {
      const f = await findSession(a);
      if ("error" in f) return { error: f.error as string };
      return { preview: `Confirmar a sessão de ${f.patient.full_name}: ${f.session.discipline}, ${fmtDT(f.session.starts_at)}.` };
    },
    async (a) => {
      const f = await findSession(a);
      if ("error" in f) throw new Error(f.error as string);
      await audit("mcp_confirmar_presenca", "appointments", f.session.id, { status: "agendada" }, { status: "confirmada" });
      const { data: updated, error } = await db
        .from("appointments")
        .update({ status: "confirmada", confirmed_at: new Date().toISOString(), confirmed_via: "assistente_ia" })
        .eq("id", f.session.id)
        .eq("status", "agendada")
        .eq("is_evaluation", false)
        .eq("is_provisional", false)
        .is("checkin_at", null)
        .select("id");
      if (error) throw new Error(error.message);
      if (!updated?.length) throw new Error("a sessão mudou de situação antes da confirmação; nada foi alterado");
      return `Sessão de ${f.patient.full_name} (${f.session.discipline}, ${fmtDT(f.session.starts_at)}) confirmada.`;
    },
  );
}
