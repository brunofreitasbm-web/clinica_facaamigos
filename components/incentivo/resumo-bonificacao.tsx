import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";
import { clienteIncentivo, COLUNAS_ENTRADA, hojeNaClinica, mesesFechados, type Entrada } from "@/lib/incentivo/dados";
import { competenciaAberta, nomeDoMes, somarMeses } from "@/lib/incentivo/formularios";
import { formatBRL } from "@/lib/incentivo/moeda";
import { comparativo, resumirMes } from "@/lib/incentivo/resumo";

/** Incentivo da própria pessoa dentro da tela de bonificação. Some para quem não participa. */
export async function ResumoIncentivo({ profileId, href }: { profileId: string; href: string }) {
  if (!(await participaDoIncentivo(profileId))) return null;
  const supabase = await clienteIncentivo();
  const [entradasR, fechadas] = await Promise.all([
    supabase.from("incentive_entries").select(COLUNAS_ENTRADA).eq("profile_id", profileId),
    mesesFechados(supabase),
  ]);
  if (entradasR.error) return null;
  const entradas = entradasR.data as Entrada[];
  const mes = competenciaAberta(hojeNaClinica(), fechadas);
  const atual = resumirMes(entradas, mes).totalCents;
  const c = comparativo(atual, resumirMes(entradas, somarMeses(mes, -1)).totalCents);

  return (
    <Link href={href} className="card flex min-h-[44px] items-center justify-between gap-3 border border-[var(--color-neutral-200)] no-underline">
      <span className="flex flex-col gap-1">
        <span className="text-base font-semibold text-ink">Incentivo de {nomeDoMes(mes)}</span>
        <span className="text-sm text-ink-soft">
          {c.sentido === "sem_base" ? "sem mês anterior para comparar" : c.sentido === "igual" ? "igual ao mês anterior" : `${c.sentido === "alta" ? "▲" : "▼"} ${c.pontos}% vs. mês anterior`}
        </span>
      </span>
      <span className="flex items-center gap-2 text-xl font-semibold tabular-figure" style={{ color: "var(--color-accent)" }}>
        {formatBRL(atual)}
        <ArrowRight size={18} aria-hidden />
      </span>
    </Link>
  );
}
