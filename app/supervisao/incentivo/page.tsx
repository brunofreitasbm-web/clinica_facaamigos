import type { Metadata } from "next";
import { PainelIncentivo } from "@/components/incentivo/painel";

export const metadata: Metadata = { title: "Incentivo da equipe" };
export const dynamic = "force-dynamic";

/** A supervisão acompanha o incentivo da equipe (só leitura); fechar mês e pagar é do gestor. */
export default async function IncentivoSupervisaoPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PainelIncentivo modo="leitura" caminho="/supervisao/incentivo" mes={mes} />
    </main>
  );
}
