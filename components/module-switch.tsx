"use client";

import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { Menu, MenuLink } from "@/components/ui/menu";
import { moduleSwitchTargets } from "@/lib/module-switch-pure";

/**
 * Troca rápida de módulo, ao lado da logo. Com um destino só (supervisor) é
 * um botão de 1 clique; com vários (gestor) abre a lista de módulos. Não
 * renderiza nada para quem tem um módulo só.
 */
export function ModuleSwitch({
  role,
  pathname,
}: {
  role: string | null | undefined;
  pathname: string | null;
}) {
  const targets = moduleSwitchTargets(role, pathname);
  if (targets.length === 0) return null;

  if (targets.length > 1) {
    return (
      <div className="module-switch">
        <Menu
          label="Trocar de módulo"
          tone="on-accent"
          trigger={
            <>
              <ArrowLeftRight size={15} aria-hidden />
              Trocar módulo
            </>
          }
        >
          {targets.map((t) => (
            <MenuLink key={t.href} href={t.href}>
              {t.label}
            </MenuLink>
          ))}
        </Menu>
      </div>
    );
  }

  const target = targets[0];
  return (
    <Link
      href={target.href}
      aria-label={`Trocar para ${target.label}`}
      title={`Trocar para ${target.label}`}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-nav-item no-underline transition-all duration-150 active:scale-95 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      style={{
        color: "var(--color-on-accent)",
        background:
          "color-mix(in srgb, var(--color-on-accent) 16%, transparent)",
      }}
    >
      <ArrowLeftRight size={15} aria-hidden />
      <span>{target.label}</span>
    </Link>
  );
}
