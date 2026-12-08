"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleProtocolActive } from "./actions";

export function ProtocolActiveToggle({
  protocolId,
  protocolSlug,
  protocolName,
  initialActive,
  hasMeusProgressosActive,
}: {
  protocolId: string;
  protocolSlug: string;
  protocolName: string;
  initialActive: boolean;
  hasMeusProgressosActive: boolean;
}) {
  const router = useRouter();
  const [active, setActive] = useState(initialActive);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleToggle() {
    const nextActive = !active;
    if (!nextActive && protocolSlug === "vbmapp") {
      const playgroundNotice = hasMeusProgressosActive
        ? " O Playground passará automaticamente a usar o protocolo Meus Progressos para novas avaliações."
        : " Cadastre e mantenha o protocolo Meus Progressos ativo para que o Playground passe a usá-lo.";
      const confirmed = window.confirm(
        `Desativar ${protocolName}? As avaliações já registradas continuam preservadas no histórico.${playgroundNotice}`,
      );
      if (!confirmed) return;
    }

    setError(null);
    setActive(nextActive);
    startTransition(async () => {
      const result = await toggleProtocolActive(protocolId, nextActive);
      if (!result.success) {
        setActive(!nextActive);
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={isPending}
        onClick={handleToggle}
        aria-pressed={active}
        aria-label={active ? `Desativar ${protocolName}` : `Ativar ${protocolName}`}
        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
          active
            ? "border-status-positive-border bg-status-positive-bg text-status-positive-text hover:opacity-85"
            : "border-paper-line-strong bg-paper-subtle text-ink-faint hover:text-ink"
        }`}
      >
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            active ? "bg-status-positive-text" : "bg-ink-faint"
          }`}
        />
        {isPending ? "Salvando…" : active ? "Ativo · Desativar" : "Inativo · Ativar"}
      </button>
      {error && <span className="text-[11px] text-status-negative-text">{error}</span>}
    </div>
  );
}
