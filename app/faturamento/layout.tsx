import { FaturamentoHeader } from "./faturamento-header";

/**
 * O cabeçalho fica no layout, como app/recepcao/layout.tsx faz com a
 * RecepcaoNav: assim a barra não desmonta e remonta a cada navegação.
 */
export default function FaturamentoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FaturamentoHeader />
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
