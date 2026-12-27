import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, FileText, Trophy } from "lucide-react";
import { BadgeComNome } from "@/components/destaques/badge";
import { EquipeSubnav } from "@/components/equipe-subnav";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { apurarMes, badgesPorPessoa, carregarConfiguracao, clienteDestaques, hojeNaClinica, publicacaoDoMes } from "@/lib/destaques/dados";
import { ehMes, impedimento, mesDaData, METRICAS, nomeDoGrupo, nomeDoMes, somarMeses, variacao, type BadgeKey, type GrupoApurado } from "@/lib/destaques/pure";
import { requireStaff } from "@/lib/require-staff";
import { alternarPrograma, publicarMes, retirarPublicacao } from "./actions";
import { BotaoEnviar } from "./botoes";

export const metadata: Metadata = { title: "Destaques da equipe" };
export const dynamic = "force-dynamic";

const nota = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function TabelaDoGrupo({ g, anterior, minTarefas, badges }: { g: GrupoApurado; anterior: GrupoApurado; minTarefas: number; badges: Map<string, BadgeKey[]> }) {
  const eleitos = new Map(g.destaques.map((d) => [d.pessoaId, d.tipo]));
  const comTarefa = g.pessoas.filter((p) => p.tarefas > 0);
  return (
    <section aria-labelledby={`g-${g.grupo}`} className="flex flex-col gap-2">
      <h2 id={`g-${g.grupo}`} className="m-0 text-base font-semibold text-ink">{nomeDoGrupo(g.grupo)}</h2>
      {comTarefa.length === 0 ? (
        <p className="m-0 text-sm text-ink-soft">Nenhuma tarefa registrada neste mês.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
          {comTarefa.map((p) => {
            const tipo = eleitos.get(p.id);
            const v = variacao(p.pontos, anterior.pessoas.find((x) => x.id === p.id)?.pontos ?? null);
            return (
              <li key={p.id}>
                <details>
                  <summary className="flex min-h-[44px] cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                    <span className="min-w-0 flex-1 font-semibold text-ink">{p.nome}</span>
                    {tipo && (
                      <span className="tag tag-positive inline-flex items-center gap-1">
                        <Trophy size={13} aria-hidden /> {tipo === "destaque" ? "Destaque" : "Meta atingida"}
                      </span>
                    )}
                    {p.posicao === null && <span className="tag tag-neutral">Menos de {minTarefas} tarefas</span>}
                    <span className="text-sm text-ink-soft">{v ? v.texto : "sem mês anterior para comparar"}</span>
                    <strong className="tabular-figure w-24 text-right text-ink">{p.pontos === null ? "sem nota" : `${nota(p.pontos)} pontos`}</strong>
                  </summary>
                  <ul className="m-0 flex list-none flex-col gap-1 px-4 pb-4 pt-0 text-sm text-ink-soft">
                    {p.itens.map((i) => (
                      <li key={i.key} className="flex flex-wrap justify-between gap-x-4">
                        <span>{METRICAS[i.key].label}</span>
                        <span className="tabular-figure">{i.certas} de {i.total} no combinado ({Math.round(i.pct)}%, meta {nota(i.meta)}%)</span>
                      </li>
                    ))}
                    {badges.has(p.id) && (
                      <li className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2">
                        Badges conquistados: {badges.get(p.id)!.map((b) => <BadgeComNome key={b} badge={b} />)}
                      </li>
                    )}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default async function DestaquesGestorPage({ searchParams }: { searchParams: Promise<{ mes?: string; erro?: string }> }) {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) throw new Error(staff.error);
  const { mes: pedido, erro } = await searchParams;
  const db = await clienteDestaques();
  const cfg = await carregarConfiguracao(db);

  if (!cfg) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-canvas">
        <EquipeSubnav activeTab="destaques" />
        <PageHeader title="Destaques da equipe" />
        <PageContainer>
          <p className="m-0 text-sm text-ink-soft">Falta instalar os Destaques no banco de dados. Depois disso, a configuração aparece aqui.</p>
        </PageContainer>
      </div>
    );
  }

  const hoje = hojeNaClinica();
  const mesAtual = mesDaData(hoje);
  // Abre no último mês terminado, que é o que se publica; antes do início do programa, na prévia do mês atual.
  const fechado = somarMeses(mesAtual, -1);
  const mes = ehMes(pedido) && pedido <= mesAtual ? pedido : fechado >= cfg.programa.inicio ? fechado : mesAtual;
  const [atual, anterior, publicado, badges] = await Promise.all([
    apurarMes(db, cfg, mes),
    apurarMes(db, cfg, somarMeses(mes, -1)),
    publicacaoDoMes(db, mes),
    badgesPorPessoa(db),
  ]);
  const motivo = impedimento({
    ligado: cfg.programa.ligado, inicio: cfg.programa.inicio, mes, hoje,
    destaques: atual.grupos.reduce((s, g) => s + g.destaques.length, 0),
  });
  const seta = "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink-soft hover:text-ink";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <EquipeSubnav activeTab="destaques" />
      <PageHeader
        title="Destaques da equipe"
        description="Reconhecimento mensal por função, sem valor pago. A equipe vê só os destaques publicados; a nota de cada um só ele e o gestor veem."
        actions={
          <>
            <form action={alternarPrograma}>
              <input type="hidden" name="ligar" value={String(!cfg.programa.ligado)} />
              <BotaoEnviar enviando="Salvando…" className={cfg.programa.ligado ? "btn btn-ghost" : "btn btn-primary"}>
                {cfg.programa.ligado ? "Desligar programa" : "Ligar programa"}
              </BotaoEnviar>
            </form>
            <Link href="/gestor/destaques/configuracoes" className="btn btn-secondary">Configurar</Link>
          </>
        }
      />
      <PageContainer>
        {erro && <p role="alert" className="m-0 rounded-lg bg-status-negative-soft px-4 py-3 text-sm font-semibold text-status-negative-text">{erro}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Mês apurado" className="flex items-center gap-1">
            <Link href={`/gestor/destaques?mes=${somarMeses(mes, -1)}`} aria-label="Mês anterior" className={seta}><ChevronLeft size={18} aria-hidden /></Link>
            <strong className="min-w-[150px] text-center text-ink">{nomeDoMes(mes)}</strong>
            {mes < mesAtual && <Link href={`/gestor/destaques?mes=${somarMeses(mes, 1)}`} aria-label="Próximo mês" className={seta}><ChevronRight size={18} aria-hidden /></Link>}
          </nav>
          {publicado ? (
            <div className="flex flex-wrap items-center gap-2">
              <form action={retirarPublicacao}>
                <input type="hidden" name="mes" value={mes} />
                <BotaoEnviar enviando="Retirando…" className="btn btn-ghost">Retirar publicação</BotaoEnviar>
              </form>
              <a href={`/api/arquivos/destaques/${mes}`} target="_blank" rel="noreferrer" className="btn btn-primary inline-flex items-center gap-2">
                <FileText size={16} aria-hidden /> Abrir circular em PDF
              </a>
            </div>
          ) : motivo ? (
            <p className="m-0 text-sm text-ink-soft">{motivo}</p>
          ) : (
            <form action={publicarMes}>
              <input type="hidden" name="mes" value={mes} />
              <BotaoEnviar enviando="Publicando…">Publicar destaques</BotaoEnviar>
            </form>
          )}
        </div>

        {publicado && (
          <p className="m-0 rounded-lg bg-status-positive-soft px-4 py-3 text-sm text-status-positive-text">
            Publicado para a equipe: <strong>{publicado.destaques.map((d) => d.nome).join(", ")}</strong>.
          </p>
        )}

        {atual.semResposta > 0 && (
          <p className="m-0 rounded-lg bg-status-pending-soft px-4 py-3 text-sm text-status-pending-text">
            <strong>{atual.semResposta}</strong> {atual.semResposta === 1 ? "família pediu" : "famílias pediram"} atendente e não {atual.semResposta === 1 ? "teve" : "tiveram"} resposta humana até a conversa ser encerrada
            {" "}(mês anterior: {anterior.semResposta}). Não conta na nota de ninguém.{" "}
            <Link href="/recepcao/atendimento" className="font-semibold underline">Ver conversas</Link>
          </p>
        )}

        {atual.grupos.map((g, i) => <TabelaDoGrupo key={g.grupo} g={g} anterior={anterior.grupos[i]} minTarefas={cfg.programa.minTarefas} badges={badges} />)}
      </PageContainer>
    </div>
  );
}
