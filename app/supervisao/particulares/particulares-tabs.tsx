import Link from "next/link";

const TABS = [
  { key: "pacientes", label: "Pacientes", href: "/supervisao/particulares" },
  { key: "contratos", label: "Contratos", href: "/supervisao/contratos" },
  { key: "painel", label: "Recebimentos", href: "/supervisao/particulares/painel" },
  { key: "cobranca", label: "Conexão Asaas", href: "/supervisao/particulares/cobranca" },
] as const;

/** Abas do menu Particular: telas irmãs, mesma navegação em todas. `pendencias` = cobranças vencidas, aparece em Recebimentos. */
export function ParticularesTabs({ active, pendencias = 0 }: { active: (typeof TABS)[number]["key"]; pendencias?: number }) {
  return (
    <nav aria-label="Seções de Particular" className="flex gap-1 overflow-x-auto border-b border-neutral-200">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold no-underline ${
            t.key === active ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
          } ${t.key === "cobranca" ? "ml-auto" : ""}`}
        >
          {t.label}
          {t.key === "painel" && pendencias > 0 && (
            <span className="rounded-full px-2 text-xs" style={{ background: "var(--color-status-negative-soft)", color: "var(--color-status-negative-text)" }}>
              {pendencias} {pendencias === 1 ? "vencida" : "vencidas"}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
