import { PatientSheet, type PatientSheetSection } from "../../../pacientes/[id]/patient-sheet";
import { PatientPanelShell } from "./patient-panel-shell";

export const dynamic = "force-dynamic";

const SECTIONS: PatientSheetSection[] = ["pendencias", "cadastro", "situacao"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ficha do paciente como painel lateral: qualquer clique na lista (linha, pílula,
 * status, Editar) abre este mesmo painel, já na seção clicada. Abrir a URL direto
 * (ou F5) cai na página cheia em pacientes/[id].
 */
export default async function PatientPanelPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ secao?: string }>;
}) {
  const [{ id }, { secao }] = await Promise.all([params, searchParams]);
  // /pacientes/pendencias e /pacientes/novo são telas próprias, não pacientes.
  if (!UUID_RE.test(id)) return <PatientPanelShell hardNavigateTo={`/recepcao/pacientes/${id}`} />;

  return (
    <PatientPanelShell>
      <PatientSheet id={id} secao={SECTIONS.find((s) => s === secao) ?? null} />
    </PatientPanelShell>
  );
}
