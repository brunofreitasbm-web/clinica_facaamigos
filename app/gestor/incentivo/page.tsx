import type { Metadata } from "next";
import { PainelIncentivo } from "@/components/incentivo/painel";

export const metadata: Metadata = { title: "Incentivo" };
export const dynamic = "force-dynamic";

export default async function IncentivoPage({ searchParams }: { searchParams: Promise<{ mes?: string; erro?: string }> }) {
  const { mes, erro } = await searchParams;
  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PainelIncentivo modo="gestor" caminho="/gestor/incentivo" mes={mes} erro={erro} />
    </main>
  );
}
