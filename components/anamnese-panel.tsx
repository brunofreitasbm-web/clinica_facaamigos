import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { AnamneseForm } from "@/components/anamnese-form";
import { PreAnamnesisCard } from "@/components/pre-anamnesis-card";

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
      .select("id, conducted_at, free_text, structured, profiles!conducted_by(full_name)")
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

  const s = (existing.structured as Record<string, string | null>) || {};

  return (
    <div className="w-full space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-kicker">Já registrada</div>
          <p className="text-sm text-ink-soft">
            Conduzida por {conductedByName ?? "—"} em {fmtDateTime(existing.conducted_at)}.
          </p>
        </div>

        {/* Último passo do acolhimento: o TCLE impresso, assinado pelo
            responsável e arquivado em papel no prontuário da clínica. */}
        <div className="card">
          <div className="card-kicker">Último passo</div>
          <h3 className="text-sm font-semibold text-ink">Termo de Consentimento Livre e Esclarecido (TCLE)</h3>
          <p className="mt-1 text-sm text-ink-soft">
            Sai no timbre da clínica já preenchido com os dados da criança e do responsável. Imprima em 2 vias, colha a
            assinatura do responsável ainda no acolhimento e arquive uma via no prontuário físico.
          </p>
          <Link href={tcleHref} className="btn btn-primary mt-3 inline-flex self-start no-underline">
            Abrir e imprimir o TCLE
          </Link>
        </div>
      </div>

      <PreAnamnesisCard row={prefill} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">

      {/* Diagnóstico e Dados Clínicos — vivem na ficha do paciente (patients),
          não em anamneses.structured, porque são atualizáveis depois da 1ª
          avaliação (pela recepção, por exemplo). */}
      {(patient?.cid ||
        patient?.support_level ||
        patient?.medication ||
        patient?.allergies ||
        patient?.comorbidities) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Diagnóstico e Dados Clínicos</h3>
          {patient?.cid && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">CID</p>
              <p className="mt-1 text-sm text-ink">{patient.cid}</p>
            </div>
          )}
          {patient?.support_level && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Nível de Suporte</p>
              <p className="mt-1 text-sm text-ink">{patient.support_level}</p>
            </div>
          )}
          {patient?.comorbidities && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Comorbidades</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{patient.comorbidities}</p>
            </div>
          )}
          {patient?.medication && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Medicação e Uso</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{patient.medication}</p>
            </div>
          )}
          {patient?.allergies && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Alergias</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{patient.allergies}</p>
            </div>
          )}
        </div>
      )}

      {(s.chief_complaint || s.complaint_history) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Queixa e História Atual</h3>
          {s.chief_complaint && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Queixa Principal</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.chief_complaint}</p>
            </div>
          )}
          {s.complaint_history && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">História da Queixa</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.complaint_history}</p>
            </div>
          )}
        </div>
      )}

      {(s.gestational_history || s.motor_development || s.language_development || s.cognitive_development) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Histórico do Desenvolvimento</h3>
          {s.gestational_history && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Gestação e Parto</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.gestational_history}</p>
            </div>
          )}
          {s.motor_development && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Desenvolvimento Motor</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.motor_development}</p>
            </div>
          )}
          {s.language_development && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Desenvolvimento da Linguagem</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.language_development}</p>
            </div>
          )}
          {s.cognitive_development && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Desenvolvimento Cognitivo</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.cognitive_development}</p>
            </div>
          )}
        </div>
      )}

      {(s.allergies || s.medications || s.medical_history) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Histórico Médico e Saúde</h3>
          {s.allergies && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Alergias e Intolerâncias</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.allergies}</p>
            </div>
          )}
          {s.medications && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Medicações em Uso</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.medications}</p>
            </div>
          )}
          {s.medical_history && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Cirurgias e Hospitalizações</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.medical_history}</p>
            </div>
          )}
        </div>
      )}

      {(s.previous_treatments || s.treatment_outcomes) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Histórico de Tratamentos Anteriores</h3>
          {s.previous_treatments && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Terapias e Acompanhamentos Prévios</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.previous_treatments}</p>
            </div>
          )}
          {s.treatment_outcomes && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Resultados de Tratamentos Anteriores</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.treatment_outcomes}</p>
            </div>
          )}
        </div>
      )}

      {(s.family_composition || s.routine || s.school) && (
        <div className="card">
          <h3 className="text-sm font-semibold text-ink">Contexto Familiar e Escolar</h3>
          {s.family_composition && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Composição Familiar</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.family_composition}</p>
            </div>
          )}
          {s.routine && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Rotina Diária</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{s.routine}</p>
            </div>
          )}
          {s.school && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">Situação Escolar</p>
              <p className="mt-1 text-sm text-ink">{s.school}</p>
            </div>
          )}
        </div>
      )}

      {s.family_priorities && (
        <div className="card lg:col-span-2">
          <h3 className="text-sm font-semibold text-ink">Prioridades da Família</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{s.family_priorities}</p>
        </div>
      )}
      </div>
    </div>
  );
}
