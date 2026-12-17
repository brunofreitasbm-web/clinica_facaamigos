import { Suspense } from "react";
import { getSessionProfile } from "@/lib/session-profile";
import { TerapeutaBottomNav } from "@/components/terapeuta-bottom-nav";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getReadyForDevolutiva } from "@/lib/playground/ready-for-devolutiva";
import { ReadyDevolutivaBalloon } from "@/components/ready-devolutiva-balloon";

async function TerapeutaNavByRole() {
  const { profile } = await getSessionProfile();

  return <TerapeutaBottomNav role={profile?.role ?? null} canCreatePts={profile?.can_create_pts ?? false} />;
}

/** Só para terapeuta avaliador. Fica em Suspense: não atrasa a página. */
async function ReadyForDevolutiva() {
  const { user, profile } = await getSessionProfile();
  if (!user || profile?.role !== "terapeuta") return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("is_evaluator").eq("id", user.id).maybeSingle();
  if (!data?.is_evaluator) return null;
  const ready = await getReadyForDevolutiva(createAdminClient());
  return <ReadyDevolutivaBalloon items={ready} />;
}

export default function TerapeutaLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<TerapeutaBottomNav role="terapeuta" />}>
        <TerapeutaNavByRole />
      </Suspense>
      <Suspense fallback={null}>
        <ReadyForDevolutiva />
      </Suspense>
      {children}
    </>
  );
}

