import { Suspense } from "react";
import { SupervisaoTabProvider } from "./supervisao-tab-context";
import { SupervisaoHeader } from "@/components/supervisao-header";
import { BonusFloatingWidget } from "@/components/bonus-floating-widget";
import { ParticularSaleAlert } from "@/components/particular-sale-alert";
import { FamiliaFab } from "@/components/familia-fab";
import { ReadyDevolutivaGate } from "@/components/ready-devolutiva-gate";
import { ReportDueGate } from "@/components/report-due-gate";
import { getSessionProfile } from "@/lib/session-profile";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";

export default async function SupervisaoLayout({ children }: { children: React.ReactNode }) {
  let userName: string | null = null;
  let temIncentivo = false;
  try {
    const { user, profile } = await getSessionProfile();
    if (user) {
      const participa = await participaDoIncentivo(user.id);
      temIncentivo = participa || profile?.role === "gestor";
      userName = profile?.full_name?.trim() || user.email || null;
    }
  } catch {
    // Sem nome o cabeçalho cai no rótulo genérico; nunca derruba o módulo.
    userName = null;
  }

  return (
    <SupervisaoTabProvider>
      <div className="flex min-h-0 flex-1 flex-col">
        <SupervisaoHeader userName={userName} temIncentivo={temIncentivo} />
        <Suspense fallback={null}>
          <ReadyDevolutivaGate />
        </Suspense>
        <Suspense fallback={null}>
          <ReportDueGate />
        </Suspense>
        {children}
        <BonusFloatingWidget />
        <FamiliaFab />
        <ParticularSaleAlert />
      </div>
    </SupervisaoTabProvider>
  );
}
