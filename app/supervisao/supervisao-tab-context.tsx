"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { PendenciasData } from "./pendencias-actions";

/**
 * As abas de dados de /supervisao (Agenda de Anamnese, PTS,
 * Pendências) trocam de conteúdo sem navegar — o conteúdo de cada uma é
 * pré-carregado só na page.tsx raiz (app/supervisao/page.tsx), então não tem
 * rota própria.
 *
 * O contexto vive no layout.tsx, acima de toda a árvore de /supervisao, e não
 * na page.tsx raiz. Isso permite:
 * 1. O cabeçalho (components/supervisao-header.tsx) ficar persistente em
 *    TODAS as rotas do módulo.
 * 2. A aba selecionada sobreviver a uma ida-e-volta pra outra rota do
 *    módulo (o estado dentro da page.tsx raiz seria perdido ao navegar).
 *
 * A grade semanal completa só abre pelo botão "Agenda Manual" do cabeçalho
 * (ver manualScheduleOpen abaixo).
 */
export type SupervisaoTabKey = "agenda1a" | "planos" | "pendencias";

type Counts = Partial<Record<SupervisaoTabKey, number>>;
/** Abas com pendência que precisa de olhos AGORA (ex.: laudo aguardando validação do supervisor) ganham o badge piscante em vez do pill neutro. */
type UrgentFlags = Partial<Record<SupervisaoTabKey, boolean>>;

type Ctx = {
  tab: SupervisaoTabKey;
  setTab: (t: SupervisaoTabKey) => void;
  counts: Counts;
  setCounts: (c: Counts | ((prev: Counts) => Counts)) => void;
  urgent: UrgentFlags;
  setUrgent: (u: UrgentFlags) => void;
  /** Botão "Agenda Manual" do cabeçalho — abre a grade semanal completa em
   * tela cheia por cima de qualquer rota do módulo. O
   * conteúdo só é renderizado pela SupervisaoShell (raiz), então clicar no
   * botão fora de "/supervisao" primeiro navega pra lá e o flag já vem
   * ligado quando a shell montar. */
  manualScheduleOpen: boolean;
  setManualScheduleOpen: (v: boolean) => void;
  /** Pendências já carregadas (a aba busca só ao abrir; null = ainda não abriu). */
  pendencias: PendenciasData | null;
  setPendencias: (p: PendenciasData | null) => void;
};

const SupervisaoTabContext = createContext<Ctx>({
  tab: "agenda1a",
  setTab: () => {},
  counts: {},
  setCounts: () => {},
  urgent: {},
  setUrgent: () => {},
  manualScheduleOpen: false,
  setManualScheduleOpen: () => {},
  pendencias: null,
  setPendencias: () => {},
});

/** Permite que um painel filho troque a aba ativa sem navegar. */
export function useSupervisaoTab() {
  return useContext(SupervisaoTabContext);
}

export function SupervisaoTabProvider({ children }: { children: ReactNode }) {
  const [tab, setTab] = useState<SupervisaoTabKey>("agenda1a");
  const [counts, setCounts] = useState<Counts>({});
  const [urgent, setUrgent] = useState<UrgentFlags>({});
  const [manualScheduleOpen, setManualScheduleOpen] = useState(false);
  const [pendencias, setPendencias] = useState<PendenciasData | null>(null);

  return (
    <SupervisaoTabContext.Provider
      value={{ tab, setTab, counts, setCounts, urgent, setUrgent, manualScheduleOpen, setManualScheduleOpen, pendencias, setPendencias }}
    >
      {children}
    </SupervisaoTabContext.Provider>
  );
}
