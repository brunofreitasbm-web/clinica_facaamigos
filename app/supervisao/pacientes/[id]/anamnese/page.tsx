import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AnamnesePanel } from "@/components/anamnese-panel";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";

export const dynamic = "force-dynamic";

export default async function AnamnesePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: patient } = await supabase.from("patients").select("id, full_name").eq("id", id).maybeSingle();
  if (!patient) notFound();

  return (
    <main className="flex flex-1 flex-col">
      <PageContainer>
        <div>
          <Link href={`/recepcao/pacientes/${id}`} className="text-[13px] font-semibold no-underline" style={{ color: "var(--color-accent)" }}>
            ← {patient.full_name}
          </Link>
        </div>
        <PageHeader title="1ª Avaliação (Anamnese ampliada)" context="Etapa 3" />

        <AnamnesePanel
          patientId={id}
          returnHref={`/recepcao/pacientes/${id}#checklist-entrada`}
          tcleHref={`/supervisao/pacientes/${id}/anamnese/tcle`}
        />
      </PageContainer>
    </main>
  );
}
