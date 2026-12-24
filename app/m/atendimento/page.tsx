import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAtendimentoAccess, loadAtendimentoData } from "@/lib/atendimento/load-data";
import { resolveInitialConversationId } from "@/lib/atendimento/chat-deep-link-pure";
import { MobileShell } from "./mobile-shell";
import { AddToHomeHint } from "./add-to-home-hint";
import { PushToggle } from "./push-toggle";

export const dynamic = "force-dynamic";

export default async function MobileAtendimentoPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[]; tel?: string | string[] }>;
}) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const { userId, allowed } = await getAtendimentoAccess(supabase);
  if (!userId) redirect("/login");
  if (!allowed) redirect("/login");

  const { conversations, staffNames, insurerById, pendingSlaMinutes } = await loadAtendimentoData(supabase);
  const initialSelectedId = resolveInitialConversationId(conversations, params);

  return (
    <>
      {!initialSelectedId && <PushToggle />}
      <MobileShell
        initialConversations={conversations}
        staffNames={staffNames}
        insurerById={insurerById}
        pendingSlaMinutes={pendingSlaMinutes}
        currentUserId={userId}
        initialSelectedId={initialSelectedId}
      />
      {!initialSelectedId && <AddToHomeHint />}
    </>
  );
}
