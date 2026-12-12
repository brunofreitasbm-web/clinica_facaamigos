import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { getDisabledLocks } from "@/lib/locks-server";
import { FIXED_LOCKS } from "@/lib/locks";
import { LockList } from "./lock-list";

export const dynamic = "force-dynamic";

export default async function TravaPage() {
  const disabled = await getDisabledLocks(await createClient());

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <PageHeader hideTitle title="Permissões de fluxo" description="O que um operador precisa esperar de outro." />
      <PageContainer>
        <LockList disabled={disabled} />
        <details className="mt-6">
          <summary className="cursor-pointer text-base font-semibold text-ink-soft">
            Sempre ativas ({FIXED_LOCKS.length})
          </summary>
          <ul className="mt-2 list-disc pl-5 text-base text-ink-soft">
            {FIXED_LOCKS.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      </PageContainer>
    </div>
  );
}
