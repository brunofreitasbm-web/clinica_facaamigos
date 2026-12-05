import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import Link from "next/link";
import { PageContainer } from "@/components/page-container";
import { fecharMes, registrarPagamento } from "@/app/gestor/incentivo/actions";
import { AtualizarAoAbrir } from "@/app/gestor/incentivo/atualizar";
import { COLUNAS_ENTRADA, campanhaAtiva, carregarConfiguracao, hojeNaClinica, mesesFechados, type Entrada } from "@/lib/incentivo/dados";
import { competenciaAberta, formatarPercentual, nomeDoMes, somarMeses } from "@/lib/incentivo/formularios";
import { formatBRL } from "@/lib/incentivo/moeda";
import { aguardandoPresenca, comparativo, resumirMes, type Comparativo } from "@/lib/incentivo/resumo";
import { createClient } from "@/lib/supabase/server";

const card = "rounded-xl border p-5 shadow-sm";
const cardStyle = { background: "#fff", borderColor: "var(--color-neutral-200)" } as const;
const botao = "inline-flex min-h-[44px] items-center rounded-lg px-5 text-sm font-semibold no-underline";

function Variacao({ c }: { c: Comparativo }) {
  if (c.sentido === "sem_base") return <span className="text-xs text-ink-faint">sem mês anterior para comparar</span>;
  const Icone = c.sentido === "alta" ? ArrowUp : c.sentido === "queda" ? ArrowDown : Minus;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-faint">
      <Icone aria-hidden size={14} />
      {c.sentido === "igual" ? "igual ao mês anterior" : `${c.pontos}% ${c.sentido === "alta" ? "acima" : "abaixo"} do mês anterior`}
    </span>
  );
}

function Indicador({ titulo, valor, c }: { titulo: string; valor: number; c: Comparativo }) {
  return (
    <div className={card} style={cardStyle}>
      <p className="mb-1 text-sm font-semibold text-ink-faint">{titulo}</p>
      <p className="tabular-figure text-2xl font-bold" style={{ fontFamily: "var(--font-heading)" }}>{formatBRL(valor)}</p>
      <Variacao c={c} />
    </div>
  );
}

/**
 * Painel do Incentivo. `gestor` fecha o mês e registra pagamento; `leitura` (supervisão) só acompanha a equipe.
 */
export async function PainelIncentivo({ modo, caminho, mes: mesPedido, erro }: { modo: "gestor" | "leitura"; caminho: string; mes?: string; erro?: string }) {
  const supabase = await createClient();
  const ehGestor = modo === "gestor";
  const campanha = await campanhaAtiva(supabase);

  if (!campanha) {
    return (
      <PageContainer>
        <h1 className="m-0">Incentivo</h1>
        <p className={card} style={cardStyle}>Ainda não há campanha de incentivo.</p>
        {ehGestor && <Link href="/gestor/incentivo/configuracoes" className={botao} style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>Criar a campanha</Link>}
      </PageContainer>
    );
  }

  const hoje = hojeNaClinica();
  const fechadas = await mesesFechados(supabase);
  const aberta = competenciaAberta(hoje, fechadas);
  const mes = /^\d{4}-\d{2}-01$/.test(mesPedido ?? "") ? mesPedido! : aberta;
  const cfg = await carregarConfiguracao(supabase, campanha.id);

  const [entradasR, pagamentosR, perfisR] = await Promise.all([
    supabase.from("incentive_entries").select(COLUNAS_ENTRADA).eq("campaign_id", campanha.id),
    supabase.from("incentive_payments").select("profile_id, competence"),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (entradasR.error || pagamentosR.error || perfisR.error) throw new Error("Não foi possível carregar o incentivo. Tente novamente.");
  const entradas = entradasR.data as Entrada[];
  const nomes = new Map((perfisR.data as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const funcoes = new Map(cfg.funcoes.map((f) => [f.id, f.name]));
  const pagos = new Set((pagamentosR.data as { profile_id: string; competence: string }[]).filter((p) => p.competence === mes).map((p) => p.profile_id));

  const pacientesIds = [...new Set(entradas.map((e) => e.patient_id))];
  const pac = pacientesIds.length ? await supabase.from("patients").select("id, full_name").in("id", pacientesIds) : { data: [] };
  const pacientes = new Map(((pac.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));

  const atual = resumirMes(entradas, mes);
  const anterior = resumirMes(entradas, somarMeses(mes, -1));
  const aguarda = aguardandoPresenca(entradas);
  const fechado = fechadas.includes(mes);
  const pessoas = Object.entries(atual.porPessoa).sort((a, b) => b[1] - a[1]);

  const abertas = cfg.marcacoes.filter((m) => m.ends_on === null);
  const avisos = [
    ...(abertas.length === 0 ? ["Nenhum paciente marcado ainda. Marque quem entra no programa."] : []),
    ...cfg.funcoes.filter((f) => f.active && f.scope === "clinica" && !cfg.membros.some((m) => m.role_id === f.id)).map((f) => `A função "${f.name}" está sem pessoa.`),
    ...cfg.funcoes.filter((f) => f.active && f.scope === "paciente").map((f) => ({ f, n: abertas.filter((m) => !cfg.pessoasDaMarcacao.some((p) => p.enrollment_id === m.id && p.role_id === f.id)).length })).filter((x) => x.n > 0).map((x) => `${x.n} paciente(s) sem responsável em "${x.f.name}".`),
  ];

  return (
    <PageContainer>
      {ehGestor && <AtualizarAoAbrir />}
      <h1 className="m-0">Incentivo</h1>
      <p className="text-sm text-ink-faint">
        {campanha.name} · {campanha.starts_on.split("-").reverse().join("/")} a {campanha.ends_on.split("-").reverse().join("/")} · meta de presença {formatarPercentual(campanha.attendance_target_bp)}
      </p>
      {erro && <p role="alert" className={`${card} font-semibold`} style={{ ...cardStyle, color: "var(--status-falta)" }}>{erro}</p>}

      {avisos.length > 0 && (
        <ul className={`${card} flex flex-col gap-2`} style={cardStyle}>
          {avisos.map((a) => (
            <li key={a} className="flex flex-wrap items-center gap-3 text-sm">
              <span>{a}</span>
              {ehGestor && <Link href="/gestor/incentivo/configuracoes" className="font-semibold underline">Resolver</Link>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Link href={`${caminho}?mes=${somarMeses(mes, -1)}`} className="inline-flex min-h-[44px] items-center px-3 text-sm font-semibold">← Mês anterior</Link>
        <h2 className="m-0">{nomeDoMes(mes)}{fechado ? " · fechado" : mes === aberta ? " · aberto" : ""}</h2>
        <Link href={`${caminho}?mes=${somarMeses(mes, 1)}`} className="inline-flex min-h-[44px] items-center px-3 text-sm font-semibold">Próximo mês →</Link>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Indicador titulo="Total do mês" valor={atual.totalCents} c={comparativo(atual.totalCents, anterior.totalCents)} />
        <Indicador titulo="Pagamento confirmado (1ª parcela)" valor={atual.primeiraCents} c={comparativo(atual.primeiraCents, anterior.primeiraCents)} />
        <Indicador titulo="Meta de presença (2ª parcela)" valor={atual.segundaCents} c={comparativo(atual.segundaCents, anterior.segundaCents)} />
      </section>
      {aguarda.totalCents > 0 && <p className="text-sm text-ink-faint">Aguardando presença: {formatBRL(aguarda.totalCents)} serão liberados quando as famílias cumprirem a meta.</p>}

      {ehGestor && !fechado && mes === aberta && (
        <form action={fecharMes}>
          <input type="hidden" name="competence" value={mes} />
          <button type="submit" className={botao} style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>Fechar {nomeDoMes(mes)}</button>
        </form>
      )}

      <section aria-labelledby="pessoas" className="flex flex-col gap-3">
        <h3 id="pessoas" className="m-0">Por pessoa</h3>
        {pessoas.length === 0 ? (
          <p className={card} style={cardStyle}>Nenhum valor neste mês ainda.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {pessoas.map(([pid, valor]) => {
              const linhas = entradas.filter((e) => e.profile_id === pid && e.competence === mes);
              const pago = pagos.has(pid);
              return (
                <li key={pid} className="rounded-xl border" style={cardStyle}>
                  <details>
                    <summary className="flex min-h-[48px] cursor-pointer flex-wrap items-center gap-3 px-5 py-3 font-semibold">
                      <span className="min-w-0 flex-1">{nomes.get(pid) ?? "Pessoa"}</span>
                      <span className="tabular-figure">{formatBRL(valor)}</span>
                      <span className="text-xs font-normal text-ink-faint">{pago ? "pago" : fechado ? "a pagar" : "mês aberto"}</span>
                    </summary>
                    <ul className="divide-y border-t" style={{ borderColor: "var(--color-neutral-200)" }}>
                      {linhas.map((e) => (
                        <li key={e.id} className="flex flex-wrap gap-x-4 px-5 py-2 text-sm">
                          <span className="min-w-0 flex-1">{pacientes.get(e.patient_id) ?? "Paciente"} · {funcoes.get(e.role_id) ?? "Função"}</span>
                          <span className="text-ink-faint">{e.installment === 0 ? "ajuste" : e.installment === 1 ? "pagamento confirmado" : "meta de presença"}</span>
                          <span className="tabular-figure font-semibold">{formatBRL(e.amount_cents)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                  {ehGestor && fechado && !pago && valor > 0 && (
                    <form action={registrarPagamento} className="border-t px-5 py-3" style={{ borderColor: "var(--color-neutral-200)" }}>
                      <input type="hidden" name="competence" value={mes} />
                      <input type="hidden" name="profile_id" value={pid} />
                      <input type="hidden" name="amount_cents" value={valor} />
                      <button type="submit" className="min-h-[44px] rounded-lg border px-5 text-sm font-semibold" style={{ borderColor: "var(--color-accent)", color: "var(--color-accent)" }}>Marcar como pago</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {ehGestor && <Link href="/gestor/incentivo/configuracoes" className="self-start text-sm font-semibold underline">Configurações do incentivo</Link>}
    </PageContainer>
  );
}
