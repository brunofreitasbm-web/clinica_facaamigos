import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PainelIncentivo } from "@/components/incentivo/painel";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";
import { requireStaff } from "@/lib/require-staff";

export const metadata: Metadata = { title: "Incentivo da equipe" };
export const dynamic = "force-dynamic";

/** O supervisor escolhido pelo gestor acompanha o incentivo da equipe (só leitura); fechar mês e pagar é do gestor. */
export default async function IncentivoSupervisaoPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok || (staff.role !== "gestor" && !(await participaDoIncentivo(staff.userId)))) redirect("/supervisao");
  const { mes } = await searchParams;
  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PainelIncentivo modo="leitura" caminho="/supervisao/incentivo" mes={mes} />
    </main>
  );
}
