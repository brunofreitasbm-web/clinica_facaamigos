import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getPatientRows } from "../cadastros/data";
import { PatientTable } from "./patient-table";

export const dynamic = "force-dynamic";

export default async function PacientesPage() {
  const supabase = await createClient();
  const all = await getPatientRows(supabase, DEV_CLINIC_ID);

  return (
    <>
      <div className="flex flex-1 flex-col overflow-y-auto">
        <PageHeader axisLabel="Pacientes" title="Pacientes" description="Abra um paciente para ver cadastro, anamnese, terapêutica e documentos num só lugar." />

        <PatientTable all={all} />
      </div>
    </>
  );
}
