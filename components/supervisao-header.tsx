"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { UserX, Award, Trophy, Boxes, CalendarDays, CalendarRange, CalendarClock, ShieldCheck, Trees, Wallet, Hourglass, Users, Megaphone } from "lucide-react";
import { ModuleHeader, type ModuleNavItem } from "@/components/module-header";
import { NavGroupDropdown } from "@/components/nav-group-dropdown";
import { useSupervisaoTab, type SupervisaoTabKey } from "@/app/supervisao/supervisao-tab-context";

const TABS: { key: SupervisaoTabKey; label: string }[] = [
  { key: "agenda1a", label: "Agenda" },
  { key: "planos", label: "Planos (PTS)" },
  { key: "pendencias", label: "Pendências" },
];

/**
 * Antes 7 links soltos lado a lado na barra (achado real: 11 abas/links
 * espremidos junto com as 4 TABS, sem agrupamento nenhum). Agora agrupados
 * por contexto em dropdowns — ver NavGroupDropdown — deixando na barra
 * primária só as abas de fluxo ativo.
 */
/** Link direto (sem submenu) pro Prontuário Unificado — antes vivia dentro do dropdown "Operação Clínica". */
const PRONTUARIO_LINK = { key: "prontuario-unificado", label: "Prontuário Unificado", href: "/supervisao/prontuario-unificado", icon: ShieldCheck } as const;

/** Menu próprio da Supervisão (rota e tabelas mantêm o nome antigo "playground"). */
const PLAYGROUND_LINK = { key: "playground", label: "Ambiente naturalístico", href: "/supervisao/playground", icon: Trees } as const;

/** Contratos particulares vivem dentro de Particulares (aba "Contratos e cobranças"). */
const PARTICULARES_LINK = { key: "particulares", label: "Particulares", href: "/supervisao/particulares", icon: Wallet } as const;

const GESTAO_LINKS = [
  { key: "reagendamentos", label: "Reagendamentos", href: "/supervisao/reagendamentos", icon: CalendarRange },
  { key: "lista-espera", label: "Lista de espera", href: "/supervisao/lista-espera", icon: Hourglass },
  { key: "reunioes", label: "Reuniões", href: "/supervisao/reunioes", icon: Users },
  { key: "disponibilidade", label: "Disponibilidade e feriados", href: "/supervisao/disponibilidade", icon: CalendarClock, match: ["/supervisao/feriados"] },
  { key: "recursos", label: "Recursos e reservas", href: "/supervisao/recursos", icon: Boxes },
  { key: "mural", label: "Mural da família", href: "/supervisao/mural", icon: Megaphone },
  // Leva à Recepção: sai do módulo (ícone de saída).
  { key: "emergencias", label: "Terapeuta faltou", href: "/recepcao/emergencias", icon: UserX, external: true },
] as const;

/** Links pessoais no menu do operador (barra), junto de foto, senha e sair. */
const PESSOAL_LINKS = [
  { key: "destaques", label: "Destaques", href: "/supervisao/metricas", icon: Award },
  { key: "incentivo", label: "Incentivo da equipe", href: "/supervisao/incentivo", icon: Trophy },
] as const;

/**
 * Link simples na barra (sem dropdown), com o mesmo visual de estado ativo
 * dos triggers de NavGroupDropdown, pra manter a barra consistente.
 */
function HeaderLink({ link, also = [] }: { link: { href: string; label: string; icon: typeof ShieldCheck }; also?: string[] }) {
  const pathname = usePathname();
  const Icon = link.icon;
  const isActive = [link.href, ...also].some((h) => pathname === h || pathname?.startsWith(h + "/"));
  return (
    <Link
      href={link.href}
      aria-current={isActive ? "page" : undefined}
      className={`btn menu-trigger menu-trigger--on-accent${isActive ? " is-active" : ""}`}
    >
      <Icon size={15} aria-hidden />
      {link.label}
    </Link>
  );
}

/**
 * Cabeçalho do módulo Coordenação — o <ModuleHeader> compartilhado, vivendo
 * em app/supervisao/layout.tsx (10/09/2026) em vez de dentro de
 * app/supervisao/page.tsx (via SupervisaoShell). Antes ele só existia na
 * rota raiz; as outras 5 rotas do módulo ficavam sem cabeçalho nenhum ou
 * com uma versão bespoke e sem os atalhos das outras seções.
 *
 * As 4 primeiras entradas são abas de dados (useSupervisaoTab), não rotas —
 * só têm conteúdo em "/supervisao". Clicar numa delas fora da raiz navega
 * pra lá antes de selecionar, em vez de tentar trocar uma aba que não existe
 * na tela atual.
 *
 * O botão "Agenda Geral" (canto direito, renomeado de "Agenda Manual" em
 * 14/09/2026) não é uma aba: abre a grade semanal completa em tela cheia
 * por cima de qualquer rota do módulo — é o único ponto de entrada pra
 * essa visão desde que a antiga aba "Grade" foi removida por redundância
 * (14/09/2026). Dentro dela vive o botão "Editar", pra permuta manual de
 * pacientes entre sessões (ver grade-panel.tsx).
 */
export function SupervisaoHeader({ temIncentivo }: { userName?: string | null; temIncentivo?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { tab, setTab, counts, urgent, setManualScheduleOpen } = useSupervisaoTab();
  const onRoot = pathname === "/supervisao";

  const items: ModuleNavItem[] = TABS.map((t) => ({
    key: t.key,
    label: t.label,
    selected: onRoot && tab === t.key,
    badge: onRoot ? counts[t.key] : undefined,
    badgeUrgent: onRoot ? urgent[t.key] : undefined,
    onSelect: () => {
      if (!onRoot) router.push("/supervisao");
      setTab(t.key);
    },
  }));

  return (
    <ModuleHeader
      module="Coordenação"
      navLabel="Seções da coordenação"
      items={items}
      personalLinks={PESSOAL_LINKS.filter((l) => l.key !== "incentivo" || temIncentivo)}
      actions={
        <div className="flex items-center gap-1">
          <HeaderLink link={PRONTUARIO_LINK} />
          <HeaderLink link={PLAYGROUND_LINK} />
          <HeaderLink link={PARTICULARES_LINK} also={["/supervisao/contratos"]} />
          <NavGroupDropdown label="Escala e rotina" icon={CalendarRange} links={GESTAO_LINKS} />
          <button
            type="button"
            onClick={() => {
              if (!onRoot) router.push("/supervisao");
              setManualScheduleOpen(true);
            }}
            className="btn menu-trigger menu-trigger--solid"
          >
            <CalendarDays size={15} aria-hidden />
            Agenda Geral
          </button>
        </div>
      }
    />
  );
}
