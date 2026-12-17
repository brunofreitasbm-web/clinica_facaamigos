"use client";

import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { moduleSwitchTarget } from "@/lib/module-switch-pure";

/**
 * Botão de troca rápida de módulo, ao lado da logo. Uma ação só: ir para o
 * outro módulo que o operador também usa. Não renderiza nada para quem tem
 * um módulo só. É um link (navegação normal), então não há duplo clique nem
 * estado de envio a tratar.
 */
export function ModuleSwitch({ role, pathname }: { role: string | null | undefined; pathname: string | null }) {
  const target = moduleSwitchTarget(role, pathname);
  if (!target) return null;

  return (
    <Link
      href={target.href}
      aria-label={`Trocar para ${target.label}`}
      title={`Trocar para ${target.label}`}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-nav-item no-underline transition-all duration-150 active:scale-95 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      style={{
        color: "var(--color-on-accent)",
        background: "color-mix(in srgb, var(--color-on-accent) 14%, transparent)",
      }}
    >
      <ArrowLeftRight size={15} aria-hidden />
      <span>{target.label}</span>
    </Link>
  );
}
