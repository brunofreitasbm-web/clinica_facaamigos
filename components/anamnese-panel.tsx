import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { AnamneseForm } from "@/components/anamnese-form";
import { PreAnamnesisCard } from "@/components/pre-anamnesis-card";
import { AnamneseRecord } from "@/components/anamnese-record";
import { ANAMNESE_SECTIONS, canEditAnamnese, normalizeAnamneseStructured, readAnamneseFieldValue } from "@/lib/anamnese-fields";

/**
 * Corpo da tela de 1ª avaliação (anamnese ampliada) — leitura da anamnese
 * já registrada ou, quando ainda não existe, o formulário para conduzi-la.
 *
 * Vive em `components/` porque a mesma tela é aberta por dois caminhos: a
 * supervisão (app/supervisao/pacientes/[id]/anamnese) e o terapeuta
 * avaliador (app/terapeuta/paciente/[patientId]/anamnese). O guard de papel
 * do middleware não deixa terapeuta entrar em `/supervisao`, então a rota
 * precisa existir dentro de `/terapeuta` — ver lib/anamnese-access.ts.
 */

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export async function AnamnesePanel({
  patientId,
  returnHref,
  tcleHref,
}: {
  patientId: string;
  returnHref: string;
  /**
   * Rota do TCLE impresso — último passo do acolhimento/1ª avaliação. Vem
   * por prop pelo mesmo motivo de `returnHref`: cada porta (supervisão e
   * terapeuta) tem a sua, e o guard de papel não deixa cruzar.
   */
  tcleHref: string;
}) {
  const supabase = await createClient();

  const [{ data: existing }, { data: patient }, { data: prefill }] = await Promise.all([
    supabase
      .from("anamneses")
      .select("id, conducted_at, conducted_by, free_text, structured, profiles!conducted_by(full_name)")
      .eq("patient_id", patientId)
      .order("conducted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("patients")
      .select("cid, support_level, medication, allergies, comorbidities")
      .eq("id", patientId)
      .maybeSingle(),
    // Pré-anamnese por WhatsApp (convite mais recente): o terapeuta lê antes de conduzir a consulta.
    supabase
      .from("anamnesis_prefill_requests")
      .select("status, structured, sent_at, responded_at, declined_at")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const conductedByName = existing
    ? Array.isArray(existing.profiles)
      ? existing.profiles[0]?.full_name
      : existing.profiles?.full_name
    : null;

  if (!existing) {
    return (
      <div
        className={
          prefill
            ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start xl:grid-cols-[minmax(0,1fr)_420px]"
            : "max-w-4xl space-y-6"
        }
      >
        <div className="order-2 min-w-0 lg:order-1">
          <AnamneseForm
            patientId={patientId}
            returnHref={returnHref}
            tcleHref={tcleHref}
            defaultCid={patient?.cid ?? ""}
            defaultSupportLevel={patient?.support_level ?? ""}
            defaultMedication={patient?.medication ?? ""}
            defaultAllergies={patient?.allergies ?? ""}
            defaultComorbidities={patient?.comorbidities ?? ""}
          />
        </div>
        {prefill && (
          <aside className="order-1 lg:order-2 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1">
            <PreAnamnesisCard row={prefill} />
          </aside>
        )}
      </div>
    );
  }

  const s = normalizeAnamneseStructured(existing.structured);
  const clinical = {
    cid: patient?.cid ?? null,
    supportLevel: patient?.support_level ?? null,
    comorbidities: patient?.comorbidities ?? null,
    medication: patient?.medication ?? null,
    allergies: patient?.allergies ?? null,
  };
  const values: Record<string, string | null> = {};
  for (const section of ANAMNESE_SECTIONS) {
    for (const field of section.fields) values[`${section.id}.${field.key}`] = readAnamneseFieldValue(field, s, clinical);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const canEdit = canEditAnamnese(user?.id, existing.conducted_by);

  let editedLabel: string | null = null;
  if (s.edited_at) {
    let editorName: string | null = null;
    if (s.edited_by) {
      const { data: editor } = await supabase.from("profiles").select("full_name").eq("id", s.edited_by).maybeSingle();
      editorName = editor?.full_name ?? null;
    }
    editedLabel = `Editada${editorName ? ` por ${editorName}` : ""} em ${fmtDateTime(s.edited_at)}.`;
  }

  return (
    <AnamneseRecord
      patientId={patientId}
      values={values}
      canEdit={canEdit}
      conductedLabel={`Registrada por ${conductedByName ?? "—"} em ${fmtDateTime(existing.conducted_at)}.`}
      editedLabel={editedLabel}
      tcleHref={tcleHref}
    >
      {prefill ? <PreAnamnesisCard row={prefill} /> : null}
    </AnamneseRecord>
  );
}
