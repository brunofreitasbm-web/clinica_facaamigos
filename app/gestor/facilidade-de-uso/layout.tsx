import { CadastrosSidebar } from "../cadastros/cadastros-sidebar";

export default function FacilidadeDeUsoLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-0 flex-1">
      <CadastrosSidebar />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </main>
  );
}
