import { SubNav } from "@/components/sub-nav";

/**
 * Subnav do módulo financeiro HUB (/gestor/financeiro-hub) — separado do
 * FinanceiroSubnav (/gestor/financeiro) porque são módulos diferentes: um
 * cobre só a Clínica (repasses/glosas/contas a pagar), este consolida as
 * 3 unidades do grupo (Playground, Circuito, Clínica). De propósito NÃO
 * está linkado em nenhum outro menu (GestorNav etc.) — acesso só por quem
 * conhece a URL direta, e mesmo assim só quem é 'gestor' passa pelo
 * middleware (ver lib/roles.ts ROLE_ALLOWED_PREFIXES).
 */
interface FinanceiroHubSubnavProps {
  activeTab: "dre" | "balanco" | "fluxo-caixa" | "lancamentos";
  mes: string;
}

const ITEMS = [
  { key: "dre", label: "DRE Consolidado", path: "" },
  { key: "balanco", label: "Balanço Patrimonial", path: "/balanco" },
  { key: "fluxo-caixa", label: "Fluxo de Caixa", path: "/fluxo-caixa" },
  { key: "lancamentos", label: "Lançamentos Manuais", path: "/lancamentos" },
] as const;

export function FinanceiroHubSubnav({ activeTab, mes }: FinanceiroHubSubnavProps) {
  const items = ITEMS.map(({ key, label, path }) => ({ key, label, href: `/gestor/financeiro-hub${path}?mes=${mes}` }));
  return <SubNav label="Subseções do Financeiro Hub" items={items} activeTab={activeTab} />;
}
