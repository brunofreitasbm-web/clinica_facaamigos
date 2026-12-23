"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast-provider";
import { toggleStaffActive } from "../colaboradores/actions";

export function AccessToggle({ profileId, name, active }: { profileId: string; name: string; active: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className="btn btn-ghost text-xs"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await toggleStaffActive(profileId, !active);
          if (!result.success) return toast("Não foi possível alterar o acesso. Tente de novo.", "error");
          toast(active ? `Acesso de ${name} desativado.` : `Acesso de ${name} reativado.`);
          router.refresh();
        })
      }
    >
      {isPending ? "Salvando…" : active ? "Desativar acesso" : "Reativar acesso"}
    </button>
  );
}
