import Link from "next/link";

export interface SubNavItem<K extends string = string> {
  key: K;
  label: string;
  href: string;
}

interface SubNavProps<K extends string> {
  label: string;
  items: readonly SubNavItem<K>[];
  activeTab: K;
}

export function SubNav<K extends string>({ label, items, activeTab }: SubNavProps<K>) {
  return (
    <div
      role="navigation"
      aria-label={label}
      className="flex flex-wrap border-b border-paper-line-strong px-6 sm:px-10 gap-2 sm:gap-6 bg-paper/30"
    >
      {items.map((item) => {
        const isCurrent = activeTab === item.key;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={isCurrent ? "page" : undefined}
            className={`inline-flex min-h-[44px] items-center px-2 sm:px-3 text-nav-compact sm:text-nav-item border-b-2 transition-all duration-150 active:scale-95 no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
              isCurrent ? "border-accent text-accent" : "border-transparent text-ink-faint hover:text-ink-strong hover:border-neutral-300"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
