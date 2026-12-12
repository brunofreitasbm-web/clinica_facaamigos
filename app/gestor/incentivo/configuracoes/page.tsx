import type { Metadata } from "next";
import Link from "next/link";
import type { ComponentProps } from "react";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { CheckPaciente, PessoaDaFuncao, ResponsavelDoPaciente } from "@/components/incentivo/controles";
import { PAPEIS_DO_INCENTIVO } from "@/lib/incentivo/acesso-pure";
import { clienteIncentivo, campanhaAtiva, carregarConfiguracao } from "@/lib/incentivo/dados";
import { formatarPercentual } from "@/lib/incentivo/formularios";
import { requireStaff } from "@/lib/require-staff";
import { alternarFuncao, salvarCampanha, salvarFuncao } from "../actions";

export const metadata: Metadata = { title: "Configurações do incentivo" };
export const dynamic = "force-dynamic";

const secao = "flex flex-col gap-4 rounded-xl border p-6 shadow-sm";
const secaoStyle = { background: "#fff", borderColor: "var(--color-neutral-200)" } as const;
const link = "inline-flex min-h-[44px] cursor-pointer items-center text-sm font-semibold underline";
const primario = "min-h-[44px] self-start rounded-lg px-5 text-sm font-semibold";
const primarioStyle = { background: "var(--color-accent)", color: "var(--color-on-accent)" } as const;

function Campo({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & Omit<ComponentProps<"input">, "id">) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input {...input} id={id} className="input" style={{ minHeight: 44 }} />
      {hint && <span className="text-xs font-normal text-ink-faint">{hint}</span>}
    </label>
  );
}

const dataBR = (d: string) => d.split("-").reverse().join("/");
const STATUS_INATIVOS = new Set(["alta", "evadido", "arquivado", "inativo", "desligado"]);

export default async function ConfiguracoesIncentivoPage({ searchParams }: { searchParams: Promise<{ erro?: string; busca?: string; filtro?: string }> }) {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) throw new Error(staff.error);
  const supabase = await clienteIncentivo();
  const { erro, busca = "", filtro = "todos" } = await searchParams;
  const campanha = await campanhaAtiva(supabase);
  const cfg = await carregarConfiguracao(supabase, campanha?.id ?? null);

  const [perfisR, contratosR, particularesR] = await Promise.all([
    supabase.from("profiles").select("id, full_name").eq("active", true).in("role", [...PAPEIS_DO_INCENTIVO]).order("full_name"),
    supabase.from("patient_contracts").select("patient_id, status, sessions_per_month, billing_mode").eq("plan_type", "particular"),
    supabase.from("patient_insurance").select("patient_id").eq("is_private", true),
  ]);
  if (perfisR.error || contratosR.error || particularesR.error) {
    console.error("[incentivo/configuracoes] falha ao carregar:", {
      perfis: perfisR.error,
      contratos: contratosR.error,
      particulares: particularesR.error,
    });
    throw new Error("Não foi possível carregar as configurações. Tente novamente.");
  }
  const pessoas = (perfisR.data as { id: string; full_name: string }[]).map((p) => ({ id: p.id, nome: p.full_name }));
  const abertas = new Map(cfg.marcacoes.filter((m) => m.ends_on === null).map((m) => [m.patient_id, m]));

  // Paciente particular = quem tem contrato particular OU está marcado como particular em patient_insurance (ou já marcado no programa).
  const porPaciente = new Map<string, { plano: string; ativo: boolean }>();
  for (const c of contratosR.data as { patient_id: string; status: string; sessions_per_month: number | null; billing_mode: string | null }[]) {
    const atual = porPaciente.get(c.patient_id);
    const plano = c.sessions_per_month
      ? `${c.sessions_per_month} ${c.sessions_per_month === 1 ? "sessão/mês" : "sessões/mês"}`
      : c.billing_mode === "avulsa"
        ? "Sessão avulsa"
        : "Pacote particular";
    if (!atual || (c.status === "ativo" && !atual.ativo)) porPaciente.set(c.patient_id, { plano, ativo: c.status === "ativo" });
  }
  for (const p of (particularesR.data ?? []) as { patient_id: string }[]) {
    if (!porPaciente.has(p.patient_id)) porPaciente.set(p.patient_id, { plano: "Particular", ativo: true });
  }
  for (const patientId of abertas.keys()) {
    if (!porPaciente.has(patientId)) porPaciente.set(patientId, { plano: "Particular", ativo: true });
  }

  const ids = [...porPaciente.keys()];
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) lotes.push(ids.slice(i, i + 150));
  const pacRespostas = await Promise.all(
    lotes.map((parte) => supabase.from("patients").select("id, full_name, status").in("id", parte)),
  );
  const pacientes = pacRespostas
    .flatMap((r) => (r.error ? [] : ((r.data ?? []) as { id: string; full_name: string; status: string | null }[])))
    .filter((p) => abertas.has(p.id) || !STATUS_INATIVOS.has(p.status ?? ""))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));

  const termo = busca.trim().toLowerCase();
  const lista = pacientes.filter((p) =>
    (!termo || p.full_name.toLowerCase().includes(termo)) &&
    (filtro === "incluidos" ? abertas.has(p.id) : filtro === "fora" ? !abertas.has(p.id) : true),
  );

  const funcoesAtivas = cfg.funcoes.filter((f) => f.active);
  const soma = funcoesAtivas.reduce((s, f) => s + f.percent_bp, 0);
  const porPacienteFuncoes = funcoesAtivas.filter((f) => f.scope === "paciente");

  return (
    <PageContainer>
      <Link href="/gestor/incentivo" className={link}>← Incentivo</Link>
      <PageHeader title="Configurações do incentivo" />
      {erro && <p role="alert" className={`${secao} font-semibold`} style={{ ...secaoStyle, color: "var(--status-falta)" }}>{erro}</p>}

      <section className={secao} style={secaoStyle} aria-labelledby="campanha">
        <h2 id="campanha" className="m-0">Campanha</h2>
        {campanha && (
          <p className="m-0 text-sm text-ink-faint">
            Ativa: <strong>{campanha.name}</strong>, de {dataBR(campanha.starts_on)} a {dataBR(campanha.ends_on)}. {formatarPercentual(campanha.first_installment_bp)} da parcela sai com o pagamento confirmado e o resto com a meta de presença de {formatarPercentual(campanha.attendance_target_bp)}.
          </p>
        )}
        <details open={!campanha}>
          <summary className={link}>{campanha ? "Começar uma nova campanha" : "Criar a campanha"}</summary>
          <form action={salvarCampanha} className="mt-4 flex max-w-2xl flex-col gap-4">
            <Campo id="camp-nome" label="Nome" name="name" autoComplete="off" required />
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="camp-inicio" label="Início" name="starts_on" type="date" required />
              <Campo id="camp-fim" label="Fim" name="ends_on" type="date" required />
            </div>
            <Campo id="camp-primeira" label="Parte paga ao confirmar o pagamento do mês (%)" name="first_installment" inputMode="decimal" hint="O resto é pago quando a família cumpre a meta de presença." required />
            <Campo id="camp-meta" label="Meta de presença da família (%)" name="attendance_target" inputMode="decimal" hint="Sobre as sessões do pacote no mês." required />
            <Campo id="camp-dia" label="Dia do pagamento, no mês seguinte (opcional)" name="pay_day" inputMode="numeric" />
            <button type="submit" className={primario} style={primarioStyle}>Salvar campanha</button>
          </form>
        </details>
      </section>

      <section className={secao} style={secaoStyle} aria-labelledby="funcoes">
        <h2 id="funcoes" className="m-0">Funções e quanto cada uma recebe</h2>
        <p className="m-0 text-sm text-ink-faint">Percentual sobre o valor efetivamente recebido da mensalidade. Custo total: <strong>{formatarPercentual(soma)}</strong> da mensalidade. Só os supervisores e terapeutas escolhidos aqui veem o Incentivo.</p>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {cfg.funcoes.map((f) => {
            const membro = cfg.membros.find((m) => m.role_id === f.id);
            return (
              <li key={f.id} className="flex flex-col gap-3 rounded-lg border p-4" style={{ borderColor: "var(--color-neutral-200)", opacity: f.active ? 1 : 0.6 }}>
                <div className="flex flex-wrap items-center gap-3">
                  <strong className="min-w-0 flex-1">{f.name}</strong>
                  <span>{formatarPercentual(f.percent_bp)}</span>
                  <span className="text-xs text-ink-faint">{f.scope === "clinica" ? "mesma pessoa em todos os pacientes" : "escolhida em cada paciente"}</span>
                </div>
                {f.description && <p className="m-0 text-sm text-ink-faint">{f.description}</p>}
                {f.active && f.scope === "clinica" && <PessoaDaFuncao roleId={f.id} atual={membro?.profile_id ?? ""} opcoes={pessoas} rotulo="Quem ocupa" />}
                <details>
                  <summary className={link}>Editar</summary>
                  <form action={salvarFuncao} className="mt-3 flex max-w-xl flex-col gap-4">
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="scope" value={f.scope} />
                    <input type="hidden" name="description" value={f.description ?? ""} />
                    <Campo id={`f-${f.id}-nome`} label="Nome" name="name" defaultValue={f.name} required />
                    <Campo id={`f-${f.id}-percentual`} label="Percentual (%)" name="percent" defaultValue={String(f.percent_bp / 100).replace(".", ",")} inputMode="decimal" required />
                    <button type="submit" className={primario} style={primarioStyle}>Salvar função</button>
                  </form>
                  <form action={alternarFuncao} className="mt-2">
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="active" value={String(!f.active)} />
                    <button type="submit" className="min-h-[44px] rounded-lg px-4 text-sm font-semibold text-ink-faint">{f.active ? "Desativar função" : "Reativar função"}</button>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
        <details open={cfg.funcoes.length === 0}>
          <summary className={link}>Adicionar função</summary>
          <form action={salvarFuncao} className="mt-3 flex max-w-xl flex-col gap-4">
            <Campo id="nova-funcao-nome" label="Nome da função" name="name" autoComplete="off" required />
            <Campo id="nova-funcao-percentual" label="Percentual da mensalidade (%)" name="percent" inputMode="decimal" hint="Ex.: 2,5" required />
            <Campo id="nova-funcao-descricao" label="O que a função faz (opcional)" name="description" autoComplete="off" />
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Quem recebe
              <select name="scope" className="input" style={{ minHeight: 44 }}>
                <option value="clinica">A mesma pessoa em todos os pacientes</option>
                <option value="paciente">Uma pessoa escolhida em cada paciente</option>
              </select>
            </label>
            <button type="submit" className={primario} style={primarioStyle}>Adicionar função</button>
          </form>
        </details>
      </section>

      <section id="pacientes" className={secao} style={secaoStyle} aria-labelledby="pacientes-titulo">
        <h2 id="pacientes-titulo" className="m-0">Pacientes particulares no programa</h2>
        <p className="m-0 text-sm text-ink-faint">Marque só quem chegou ou ficou por causa do trabalho da equipe. Demanda espontânea fica sem marca. A marcação vale a partir de hoje.</p>
        {!campanha ? (
          <p className="m-0 rounded-lg border p-4 text-sm" style={{ borderColor: "var(--color-neutral-200)" }}>Crie a campanha acima para poder marcar pacientes.</p>
        ) : (
          <>
            <form className="flex flex-wrap items-end gap-3" role="search">
              <Campo id="busca" label="Buscar paciente" name="busca" defaultValue={busca} autoComplete="off" />
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Mostrar
                <select name="filtro" defaultValue={filtro} className="input" style={{ minHeight: 44 }}>
                  <option value="todos">Todos ({pacientes.length})</option>
                  <option value="incluidos">No programa ({pacientes.filter((p) => abertas.has(p.id)).length})</option>
                  <option value="fora">Fora do programa ({pacientes.filter((p) => !abertas.has(p.id)).length})</option>
                </select>
              </label>
              <button type="submit" className="min-h-[44px] rounded-lg border px-5 text-sm font-semibold" style={{ borderColor: "var(--color-accent)", color: "var(--color-accent)" }}>Filtrar</button>
            </form>
            {lista.length === 0 ? (
              <p className="m-0 rounded-lg border p-4 text-sm text-ink-faint" style={{ borderColor: "var(--color-neutral-200)" }}>Nenhum paciente particular encontrado.</p>
            ) : (
              <ul className="m-0 list-none divide-y rounded-lg border p-0" style={{ borderColor: "var(--color-neutral-200)" }}>
                {lista.map((p) => {
                  const m = abertas.get(p.id);
                  return (
                    <li key={p.id} className="flex flex-col gap-2 px-4 py-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1"><CheckPaciente pacienteId={p.id} nome={p.full_name} marcado={Boolean(m)} /></div>
                        <span className="text-xs text-ink-faint">{porPaciente.get(p.id)?.plano}</span>
                        {m && <span className="text-xs text-ink-faint">desde {dataBR(m.starts_on)}</span>}
                      </div>
                      {m && porPacienteFuncoes.length > 0 && (
                        <div className="flex flex-wrap gap-4 pb-2 pl-1">
                          {porPacienteFuncoes.map((f) => (
                            <ResponsavelDoPaciente
                              key={f.id}
                              marcacaoId={m.id}
                              roleId={f.id}
                              atual={cfg.pessoasDaMarcacao.find((x) => x.enrollment_id === m.id && x.role_id === f.id)?.profile_id ?? ""}
                              opcoes={pessoas}
                              rotulo={f.name}
                            />
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>
    </PageContainer>
  );
}
