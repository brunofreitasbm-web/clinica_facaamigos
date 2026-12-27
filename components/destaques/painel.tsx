import { FileText, Trophy } from "lucide-react";
import { ArteBadge } from "@/components/destaques/badge";
import { meuResultado, minhasConquistas, ultimaPublicacao, type MeuBadge } from "@/lib/destaques/dados";
import { BADGES, criterioDoBadge, ehMarco, METRICAS, nomeDoGrupo, nomeDoMes, proximoMarco, variacao } from "@/lib/destaques/pure";

const nota = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function Trilha({ marcos, mesesBons }: { marcos: MeuBadge[]; mesesBons: number }) {
  if (marcos.length === 0) return null;
  const proximo = proximoMarco(marcos, mesesBons);
  return (
    <section aria-labelledby="sua-trilha" className="flex flex-col gap-3">
      <h2 id="sua-trilha" className="m-0 text-lg font-semibold text-ink">Sua trilha de conquistas</h2>
      <p className="m-0 text-sm text-ink">
        {proximo
          ? <>{proximo.faltam === 1 ? "Falta 1 mês bom" : `Faltam ${proximo.faltam} meses bons`} para <strong>{BADGES[proximo.key].nome}</strong>. </>
          : <strong>Trilha completa. Parabéns! </strong>}
        <span className="text-ink-soft">{mesesBons === 1 ? "Você já fez 1 mês bom" : `Você já fez ${mesesBons} meses bons`}. Mês bom é o que alcança a nota mínima definida pelo gestor.</span>
      </p>
      <ol className="m-0 grid list-none grid-cols-2 gap-y-6 p-0 sm:grid-cols-4">
        {marcos.map((b) => (
          <li key={b.key} aria-current={b.key === proximo?.key ? "step" : undefined} className="relative flex flex-col items-center gap-1 text-center">
            <span aria-hidden className={`absolute left-0 right-0 top-[52px] h-2 ${b.mes ? "bg-teal-300" : "bg-neutral-200"}`} />
            <span className="relative bg-canvas px-1"><ArteBadge badge={b.key} tamanho={104} apagado={!b.mes} /></span>
            <strong className="mt-1 text-sm text-ink">{BADGES[b.key].nome}</strong>
            <span className="text-sm text-ink-soft">{b.mes ? `Conquistado em ${nomeDoMes(b.mes)}` : criterioDoBadge(b.key, b.meses)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SeusBadges({ badges }: { badges: MeuBadge[] }) {
  if (badges.length === 0) return null;
  return (
    <section aria-labelledby="seus-badges" className="flex flex-col gap-3">
      <h2 id="seus-badges" className="m-0 text-lg font-semibold text-ink">Seus badges: {badges.filter((b) => b.mes).length} de {badges.length}</h2>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-6 p-0 sm:grid-cols-3 lg:grid-cols-5">
        {badges.map((b) => (
          <li key={b.key} className="flex flex-col items-center gap-1 text-center">
            <ArteBadge badge={b.key} tamanho={96} apagado={!b.mes} />
            <strong className="mt-1 text-sm text-ink">{BADGES[b.key].nome}</strong>
            <span className="text-sm text-ink-soft">{b.mes ? `Conquistado em ${nomeDoMes(b.mes)}` : criterioDoBadge(b.key, b.meses)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Trilha, destaques do último mês publicado, badges e, só para a própria pessoa, a nota dela. */
export async function PainelDestaques({ profileId }: { profileId: string }) {
  const [pub, { badges: todos, mesesBons }] = await Promise.all([ultimaPublicacao(), minhasConquistas(profileId)]);
  const marcos = todos.filter((b) => ehMarco(b.key));
  const badges = todos.filter((b) => !ehMarco(b.key));
  if (!pub) {
    return (
      <div className="flex flex-col gap-8">
        <Trilha marcos={marcos} mesesBons={mesesBons} />
        <p className="m-0 text-sm text-ink-soft">Ainda não há destaques publicados. Quando o gestor publicar, eles aparecem aqui.</p>
        <SeusBadges badges={badges} />
      </div>
    );
  }
  const meu = await meuResultado(profileId, pub.mes);
  const v = meu ? variacao(meu.pontos, meu.anterior) : null;

  return (
    <div className="flex flex-col gap-8">
      <Trilha marcos={marcos} mesesBons={mesesBons} />
      <section aria-labelledby="destaques-mes" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="destaques-mes" className="m-0 text-lg font-semibold text-ink">Destaques de {nomeDoMes(pub.mes)}</h2>
          <a href={`/api/arquivos/destaques/${pub.mes}`} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
            <FileText size={16} aria-hidden /> Circular em PDF
          </a>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {pub.destaques.map((d) => (
            <li key={d.pessoaId} className="flex items-start gap-3 rounded-xl border border-neutral-200 bg-white p-4">
              <Trophy size={22} aria-hidden className="mt-0.5 shrink-0 text-accent" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <strong className="text-base text-ink">{d.nome}</strong>
                <span className="text-sm text-ink-soft">{nomeDoGrupo(d.grupo)}{d.tipo === "meta" ? ", meta atingida" : ""}</span>
                <span className="text-sm text-ink">{d.motivo}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {meu && (
        <section aria-labelledby="meu-resultado" className="flex flex-col gap-3">
          <h2 id="meu-resultado" className="m-0 text-lg font-semibold text-ink">Seu resultado</h2>
          <p className="m-0 text-sm text-ink-soft">
            {meu.pontos === null ? "Você não teve tarefas do programa neste mês." : (
              <>
                <strong className="tabular-figure text-base text-ink">{nota(meu.pontos)} de 100 pontos</strong>
                {meu.posicao !== null && meu.concorrendo > 1 && <>, {meu.posicao}º lugar de {meu.concorrendo}</>}
                {meu.posicao === null && <>, sem posição: {meu.tarefas} {meu.tarefas === 1 ? "tarefa é" : "tarefas são"} menos que o mínimo do mês</>}
                {" · "}{v ? v.texto : "sem mês anterior para comparar"}.
              </>
            )}
            {" "}Só você e o gestor veem.
          </p>
          {meu.itens.length > 0 && (
            <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
              {meu.itens.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                  <span className="font-semibold text-ink">{METRICAS[i.key].label}</span>
                  <span className={`tabular-figure ${i.pct >= i.meta ? "text-status-positive-text" : "text-ink-soft"}`}>
                    {Math.round(i.pct)}% ({i.certas} de {i.total}), meta {nota(i.meta)}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <SeusBadges badges={badges} />
    </div>
  );
}
