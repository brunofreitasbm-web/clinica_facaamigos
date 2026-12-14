import Link from "next/link";

const TABS = [
  { key: "pacientes", label: "Pacientes", href: "/supervisao/particulares" },
  { key: "contratos", label: "Contratos e cobranças", href: "/supervisao/contratos" },
  { key: "painel", label: "Recebimentos", href: "/supervisao/particulares/painel" },
  { key: "cobranca", label: "Cobrança (Asaas)", href: "/supervisao/particulares/cobranca" },
] as const;

/** Abas do menu Particular: telas irmãs, mesma navegação em todas. */
export function ParticularesTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Seções de Particular" className="flex gap-1 border-b border-neutral-200">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`-mb-px min-h-11 border-b-2 px-4 py-2.5 text-sm font-semibold no-underline ${
            t.key === active ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
