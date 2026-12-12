import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";
import { clienteIncentivo, COLUNAS_ENTRADA, hojeNaClinica, mesesFechados, type Entrada } from "@/lib/incentivo/dados";
import { competenciaAberta, nomeDoMes, somarMeses } from "@/lib/incentivo/formularios";
import { formatBRL } from "@/lib/incentivo/moeda";
import { aguardandoPresenca, comparativo, resumirMes } from "@/lib/incentivo/resumo";

export const metadata: Metadata = { title: "Meu incentivo" };
export const dynamic = "force-dynamic";

const card = { background: "#fff", borderColor: "var(--color-neutral-200)" } as const;

/** O que a própria pessoa tem a ganhar no mês. A regra de acesso do banco já entrega só os lançamentos dela. */
export default async function MeuIncentivoPage() {
  const supabase = await clienteIncentivo();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sessão expirada. Entre de novo.");
  if (!(await participaDoIncentivo(user.id))) redirect("/terapeuta");
  const [r, pagamentos, funcoesR] = await Promise.all([
    supabase.from("incentive_entries").select(COLUNAS_ENTRADA).eq("profile_id", user.id),
    supabase.from("incentive_payments").select("competence, paid_on").eq("profile_id", user.id),
    supabase.from("incentive_roles").select("id, name"),
  ]);
  if (r.error || pagamentos.error || funcoesR.error) throw new Error("Não foi possível carregar o seu incentivo. Tente novamente.");
  const entradas = r.data as Entrada[];
  const funcoes = new Map((funcoesR.data as { id: string; name: string }[]).map((f) => [f.id, f.name]));
  const pagos = new Set((pagamentos.data as { competence: string }[]).map((p) => p.competence));

  const fechadas = await mesesFechados(supabase);
  const mes = competenciaAberta(hojeNaClinica(), fechadas);
  const atual = resumirMes(entradas, mes);
  const anterior = resumirMes(entradas, somarMeses(mes, -1));
  const aguarda = aguardandoPresenca(entradas);
  const c = comparativo(atual.totalCents, anterior.totalCents);
  const Icone = c.sentido === "alta" ? ArrowUp : c.sentido === "queda" ? ArrowDown : Minus;
  const doMes = entradas.filter((e) => e.competence === mes);
  const meses = [...new Set(entradas.map((e) => e.competence))].filter((m) => m !== mes).sort().reverse();

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <Link href="/terapeuta" className="inline-flex min-h-[44px] items-center text-sm font-semibold underline">← Início</Link>
        <PageHeader hideTitle title="Meu incentivo" />
        <div className="flex flex-col gap-1 rounded-xl border p-6 shadow-sm" style={card}>
          <p className="m-0 text-sm font-semibold text-ink-faint">Você tem a receber em {nomeDoMes(mes)}</p>
          <p className="tabular-figure m-0 text-4xl font-bold" style={{ color: "var(--color-accent)" }}>{formatBRL(atual.totalCents)}</p>
          <p className="m-0 inline-flex items-center gap-1 text-xs text-ink-faint">
            <Icone aria-hidden size={14} />
            {c.sentido === "sem_base" ? "sem mês anterior para comparar" : c.sentido === "igual" ? "igual ao mês anterior" : `${c.pontos}% ${c.sentido === "alta" ? "acima" : "abaixo"} do mês anterior`}
          </p>
        </div>
        {aguarda.totalCents > 0 && (
          <p className="m-0 rounded-xl border p-5 text-sm text-ink-faint" style={card}>
            Mais <strong>{formatBRL(aguarda.porPessoa[user.id] ?? 0)}</strong> serão liberados quando as famílias cumprirem a meta de presença.
          </p>
        )}
        <section aria-labelledby="mes" className="flex flex-col gap-3">
          <h2 id="mes" className="m-0">Lançamentos de {nomeDoMes(mes)}</h2>
          {doMes.length === 0 ? (
            <p className="m-0 rounded-xl border p-6 text-sm text-ink-faint" style={card}>Nada lançado neste mês ainda.</p>
          ) : (
            <ul className="m-0 list-none divide-y rounded-xl border p-0" style={card}>
              {doMes.map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-4 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">{funcoes.get(e.role_id) ?? "Função"} · {e.installment === 0 ? "ajuste" : e.installment === 1 ? "pagamento confirmado" : "meta de presença"}</span>
                  <span className="tabular-figure font-semibold">{formatBRL(e.amount_cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {meses.length > 0 && (
          <section aria-labelledby="antes" className="flex flex-col gap-3">
            <h2 id="antes" className="m-0">Meses anteriores</h2>
            <ul className="m-0 list-none divide-y rounded-xl border p-0" style={card}>
              {meses.map((m) => (
                <li key={m} className="flex flex-wrap gap-x-4 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">{nomeDoMes(m)}</span>
                  <span className="text-ink-faint">{pagos.has(m) ? "pago" : fechadas.includes(m) ? "a pagar" : "aberto"}</span>
                  <span className="tabular-figure font-semibold">{formatBRL(resumirMes(entradas, m).totalCents)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PageContainer>
    </main>
  );
}
