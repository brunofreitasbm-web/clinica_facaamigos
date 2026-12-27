"use client";

import { Award, CalendarDays, Users, ListChecks, MessageSquare, FileText, DoorOpen, ShieldCheck, Hourglass } from "lucide-react";
import { ModuleHeader, type ModuleNavItem } from "@/components/module-header";

/**
 * Cabeçalho do módulo Recepção, renderizado pelo app/recepcao/layout.tsx
 * em TODAS as telas do módulo.
 *
 * A barra em si é o <ModuleHeader> compartilhado (10/09/2026) — aqui fica só
 * a lista de itens e os badges que o layout busca no banco.
 */
const NAV_ITEMS = [
  // Ordem por frequência de uso (Pareto); Documentos, o mais raro, fica no fim (posição serial).
  { key: "agenda", label: "Hoje", href: "/recepcao", match: ["/recepcao", "/recepcao/agenda"], icon: CalendarDays },
  { key: "chegadas", label: "Chegadas", href: "/recepcao/chegadas", icon: DoorOpen },
  { key: "atendimento", label: "Conversas", href: "/recepcao/atendimento", icon: MessageSquare },
  // "Novos contatos" (antes "Fila de entrada"): famílias novas do WhatsApp, com um único próximo passo por vez.
  // O selo de contagem e o pré-cadastro moram nela.
  { key: "fila", label: "Novos contatos", href: "/recepcao/fila", match: ["/recepcao/fila", "/recepcao/pre-cadastros"], icon: ListChecks },
  // "Guias" (antes "Autorizações"): guias dos pacientes do plano que o robô do portal atende — situação de cada
  // terapia, renovação e envio pelo robô. Contato novo (1ª guia) continua em Novos contatos.
  // "Lista de espera": famílias que pediram vaga pelo WhatsApp com a agenda do convênio fechada (hoje, IASEP).
  { key: "lista-espera", label: "Lista de espera", href: "/recepcao/lista-espera", icon: Hourglass },
  { key: "autorizacoes", label: "Guias", href: "/recepcao/autorizacoes", icon: ShieldCheck },
  { key: "pacientes", label: "Pacientes", href: "/recepcao/pacientes", icon: Users },
  { key: "documentos", label: "Documentos", href: "/recepcao/documentos", icon: FileText },
  // "Cadastro IA" (/recepcao/pre-cadastros) saiu da navegação em 20/09/2026 e "Pendências" em 04/11/2026
  // (viraram pílulas em Pacientes). A validação individual continua em /recepcao/pre-cadastros/[draftId].
] as const;

/** Links pessoais no menu do operador, junto de foto, senha e sair. */
const PESSOAL_LINKS = [{ key: "destaques", label: "Destaques", href: "/recepcao/metricas", icon: Award }] as const;

export function RecepcaoNav({
  chegadasCount,
  toAuthorizeCount,
  waitlistCount,
}: {
  /** Famílias aguardando na lista de espera do WhatsApp — ver app/recepcao/lista-espera. */
  waitlistCount?: number;
  /** Famílias novas do WhatsApp na Fila de entrada (mesma conta de Autorizações) — ver app/recepcao/fila. */
  toAuthorizeCount?: number;
  /** Chegadas declaradas pelo QR ainda não confirmadas — ver app/recepcao/chegadas. */
  chegadasCount?: number;
}) {
  const items: ModuleNavItem[] = NAV_ITEMS.map((item) => ({
    ...item,
    badge: item.key === "chegadas" ? chegadasCount : item.key === "fila" ? toAuthorizeCount : item.key === "lista-espera" ? waitlistCount : undefined,
  }));

  return (
    <ModuleHeader
      module="Recepção"
      homeHref="/recepcao"
      navLabel="Seções da recepção"
      items={items}
      personalLinks={PESSOAL_LINKS}
    />
  );
}
