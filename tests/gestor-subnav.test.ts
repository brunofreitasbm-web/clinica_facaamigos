// Caracterização das sub-navegações do gestor (auditoria, equipe, financeiro, financeiro-hub):
// o HTML renderizado de cada uma. Trava a marcação, as classes e o aria-current.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installCommonMocks } from "./helpers/recepcao-actions-fake.ts";

let AuditoriaSubnav: typeof import("@/components/auditoria-subnav").AuditoriaSubnav;
let EquipeSubnav: typeof import("@/components/equipe-subnav").EquipeSubnav;
let FinanceiroSubnav: typeof import("@/components/financeiro-subnav").FinanceiroSubnav;
let FinanceiroHubSubnav: typeof import("@/components/financeiro-hub-subnav").FinanceiroHubSubnav;

before(async () => {
  installCommonMocks();
  mock.module("next/link", {
    defaultExport: function Link({ href, children, ...rest }: { href: string; children?: unknown }) {
      return createElement("a", { href, ...rest }, children as never);
    },
  });
  AuditoriaSubnav = (await import("@/components/auditoria-subnav")).AuditoriaSubnav;
  EquipeSubnav = (await import("@/components/equipe-subnav")).EquipeSubnav;
  FinanceiroSubnav = (await import("@/components/financeiro-subnav")).FinanceiroSubnav;
  FinanceiroHubSubnav = (await import("@/components/financeiro-hub-subnav")).FinanceiroHubSubnav;
});
after(() => mock.reset());

const NAV_CLASS = "flex flex-wrap border-b border-paper-line-strong px-6 sm:px-10 gap-2 sm:gap-6 bg-paper/30";
const LINK_BASE =
  "inline-flex min-h-[44px] items-center px-2 sm:px-3 text-xs sm:text-sm font-semibold border-b-2 transition-all duration-150 active:scale-95 no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const ACTIVE = "border-accent text-accent";
const IDLE = "border-transparent text-ink-faint hover:text-ink-strong hover:border-neutral-300";

function expected(label: string, links: { href: string; text: string; current?: boolean }[]): string {
  const items = links
    .map(
      (l) =>
        `<a href="${l.href}"${l.current ? ' aria-current="page"' : ""} class="${LINK_BASE} ${l.current ? ACTIVE : IDLE}">${l.text}</a>`,
    )
    .join("");
  return `<div role="navigation" aria-label="${label}" class="${NAV_CLASS}">${items}</div>`;
}

const html = (el: ReactElement) => renderToStaticMarkup(el);

test("AuditoriaSubnav: quatro abas, a ativa leva aria-current e o destaque", () => {
  assert.equal(
    html(createElement(AuditoriaSubnav, { activeTab: "sessoes" })),
    expected("Subseções de Auditoria", [
      { href: "/gestor/auditoria", text: "Acesso a Prontuários (LGPD)" },
      { href: "/gestor/auditoria/sessoes", text: "Sessões canceladas", current: true },
      { href: "/gestor/ouvidoria", text: "Ouvidoria &amp; Incidentes" },
      { href: "/gestor/facilidade-de-uso", text: "Facilidade de uso" },
    ]),
  );
});

test("EquipeSubnav: quatro abas, a ativa leva aria-current e o destaque", () => {
  assert.equal(
    html(createElement(EquipeSubnav, { activeTab: "faixas" })),
    expected("Subseções de Equipe &amp; Desempenho", [
      { href: "/gestor/bonificacao", text: "PLR &amp; Desempenho" },
      { href: "/gestor/bonificacao/config", text: "Configurar &amp; Simular" },
      { href: "/gestor/metas", text: "Metas por Cargo" },
      { href: "/gestor/configuracoes/profissionais", text: "Contratos &amp; Valor por módulo", current: true },
    ]),
  );
});

test("FinanceiroSubnav: quatro abas, a ativa leva aria-current e o destaque", () => {
  assert.equal(
    html(createElement(FinanceiroSubnav, { activeTab: "repasses" })),
    expected("Subseções do Financeiro", [
      { href: "/gestor/financeiro", text: "Repasses &amp; Glosas", current: true },
      { href: "/gestor/contratos", text: "Contratos Particulares" },
      { href: "/gestor/financeiro/contas-a-pagar", text: "Contas a Pagar" },
      { href: "/gestor/financeiro/dre", text: "DRE &amp; Fluxo de Caixa" },
    ]),
  );
});

test("FinanceiroHubSubnav: os links carregam ?mes= e a rota base do hub", () => {
  assert.equal(
    html(createElement(FinanceiroHubSubnav, { activeTab: "balanco", mes: "2026-11" })),
    expected("Subseções do Financeiro Hub", [
      { href: "/gestor/financeiro-hub?mes=2026-11", text: "DRE Consolidado" },
      { href: "/gestor/financeiro-hub/balanco?mes=2026-11", text: "Balanço Patrimonial", current: true },
      { href: "/gestor/financeiro-hub/fluxo-caixa?mes=2026-11", text: "Fluxo de Caixa" },
      { href: "/gestor/financeiro-hub/lancamentos?mes=2026-11", text: "Lançamentos Manuais" },
    ]),
  );
});
