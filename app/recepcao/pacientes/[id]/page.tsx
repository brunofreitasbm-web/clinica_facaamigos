import { BackButton } from "@/components/back-button";
import { PageContainer } from "@/components/page-container";
import { PatientSheet, type PatientSheetSection } from "./patient-sheet";

export const dynamic = "force-dynamic";

const SECTIONS: PatientSheetSection[] = ["pendencias", "cadastro", "situacao"];

export default async function PacientePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ secao?: string }>;
}) {
  const [{ id }, { secao }] = await Promise.all([params, searchParams]);

  return (
    <main className="flex flex-1 flex-col">
      <PageContainer fullBleed className="max-w-[1600px] 2xl:max-w-[2400px]">
        <div className="mb-2">
          <BackButton
            fallbackHref="/recepcao/pacientes"
            className="text-[13px] font-semibold no-underline text-accent hover:underline"
          >
            ← Voltar
          </BackButton>
        </div>
        <PatientSheet id={id} secao={SECTIONS.find((s) => s === secao) ?? null} />
      </PageContainer>
    </main>
  );
}
