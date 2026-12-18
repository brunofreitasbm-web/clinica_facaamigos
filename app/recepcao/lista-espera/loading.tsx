import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";

/** Mesmo formato da tela: cabeçalho e linhas da lista. */
export default function Loading() {
  return (
    <PageContainer>
      <PageHeader hideTitle title="Lista de espera" />
      <div role="status" aria-label="Carregando a lista de espera" aria-busy="true" className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton-shimmer h-24 rounded-2xl" />
        ))}
      </div>
    </PageContainer>
  );
}
