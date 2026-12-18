import { Suspense } from "react";
import { getSessionProfile } from "@/lib/session-profile";
import { TerapeutaBottomNav } from "@/components/terapeuta-bottom-nav";
import { ReadyDevolutivaGate } from "@/components/ready-devolutiva-gate";
import { ReportDueGate } from "@/components/report-due-gate";

async function TerapeutaNavByRole() {
  const { profile } = await getSessionProfile();

  return <TerapeutaBottomNav role={profile?.role ?? null} canCreatePts={profile?.can_create_pts ?? false} />;
}

export default function TerapeutaLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<TerapeutaBottomNav role="terapeuta" />}>
        <TerapeutaNavByRole />
      </Suspense>
      <Suspense fallback={null}>
        <ReadyDevolutivaGate />
      </Suspense>
      <Suspense fallback={null}>
        <ReportDueGate />
      </Suspense>
      {children}
    </>
  );
}

