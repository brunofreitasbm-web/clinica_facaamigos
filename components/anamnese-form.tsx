"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAnamnese } from "@/lib/anamnese-actions";

const inputClass = "mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2.5 text-[15px] text-ink";
const sectionClass = "scroll-mt-32 rounded-md border border-paper-line-strong bg-paper/60 p-4";

const FORM_SECTIONS = [
  { id: "anamnese-diagnostico", label: "Diagnóstico" },
  { id: "anamnese-queixa", label: "Queixa" },
  { id: "anamnese-desenvolvimento", label: "Desenvolvimento" },
  { id: "anamnese-saude", label: "Saúde" },
  { id: "anamnese-tratamentos", label: "Tratamentos" },
  { id: "anamnese-familia", label: "Família e Escola" },
  { id: "anamnese-prioridades", label: "Prioridades" },
  { id: "anamnese-apresentado", label: "Apresentado" },
] as const;

/**
 * `returnHref` existe porque a mesma tela é aberta por dois papéis: a
 * supervisão volta para a ficha do paciente na recepção, e o terapeuta
 * avaliador (que o guard de papel não deixa entrar em `/recepcao`) volta
 * para a ficha dele em `/terapeuta`.
 */
export function AnamneseForm({
  patientId,
  returnHref,
  tcleHref,
  defaultCid,
  defaultSupportLevel,
  defaultMedication,
  defaultAllergies,
  defaultComorbidities,
}: {
  patientId: string;
  returnHref: string;
  /**
   * Para onde o fluxo segue depois de salvar: o TCLE é o último passo do
   * acolhimento, então quem acabou de conduzir a 1ª avaliação cai direto na
   * folha pronta para imprimir e colher a assinatura, com a família ainda na
   * sala. `returnHref` continua sendo o caminho de volta do TCLE.
   */
  tcleHref: string;
  /**
   * Pré-preenchidos com o que já está em `patients` — a recepção às vezes já
   * coletou CID/medicação/alergia no acolhimento, e o avaliador só confirma
   * ou completa na 1ª avaliação em vez de redigitar do zero.
   */
  defaultCid?: string;
  defaultSupportLevel?: string;
  defaultMedication?: string;
  defaultAllergies?: string;
  defaultComorbidities?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await saveAnamnese(patientId, formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.push(tcleHref);
    });
  }

  return (
    <form
      ref={formRef}
      action={handleSubmit}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !isPending) {
          e.preventDefault();
          formRef.current?.requestSubmit();
        }
      }}
      className="flex w-full flex-col gap-5"
    >
      <nav
        aria-label="Seções da anamnese"
        className="sticky top-[61px] z-10 hidden flex-wrap items-center gap-1.5 rounded-lg border border-paper-line-strong bg-paper/95 px-3 py-2 shadow-2xs backdrop-blur-md lg:flex"
      >
        {FORM_SECTIONS.map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            className="rounded-full border border-paper-line px-2.5 py-1 text-xs font-medium text-ink-soft no-underline transition-colors hover:border-accent hover:text-accent"
          >
            {sec.label}
          </a>
        ))}
      </nav>

      <fieldset id="anamnese-diagnostico" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Diagnóstico e Dados Clínicos</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-[140px_160px_1fr]">
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">CID</label>
            <input name="cid" defaultValue={defaultCid ?? ""} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Nível de suporte</label>
            <input
              name="support_level"
              defaultValue={defaultSupportLevel ?? ""}
              placeholder="1, 2 ou 3"
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Comorbidades</label>
            <textarea name="comorbidities" rows={2} defaultValue={defaultComorbidities ?? ""} className={inputClass} />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-queixa" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Queixa e História Atual</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Queixa principal</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Por que a família procurou o serviço agora?</p>
            <textarea name="chief_complaint" rows={3} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">História da queixa</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Desde quando começou? Como tem evoluído?</p>
            <textarea name="complaint_history" rows={3} className={inputClass} />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-desenvolvimento" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Histórico do Desenvolvimento</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Gestação e parto</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Gravidez normal? Intercorrências? Como foi o parto?</p>
            <textarea name="gestational_history" rows={2} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Marcos do desenvolvimento motor</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Quando começou a segurar cabeça, rolar, sentar, andar?</p>
            <textarea name="motor_development" rows={2} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Desenvolvimento da linguagem</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Primeiras palavras, evolução da fala/linguagem</p>
            <textarea name="language_development" rows={2} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Desenvolvimento cognitivo e adaptativo</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Autonomia, brincadeiras, interação social</p>
            <textarea name="cognitive_development" rows={2} className={inputClass} />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-saude" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Histórico Médico e Saúde</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Alergias e intolerâncias</label>
            <input name="allergies" defaultValue={defaultAllergies ?? ""} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Medicações em uso</label>
            <textarea name="medications" rows={2} defaultValue={defaultMedication ?? ""} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Cirurgias e hospitalizações</label>
            <textarea name="medical_history" rows={2} className={inputClass} />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-tratamentos" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Histórico de Tratamentos Anteriores</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Terapias e acompanhamentos prévios</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Fonoaudiologia, psicologia, educação especial, etc. Quando? Por quanto tempo?</p>
            <textarea name="previous_treatments" rows={2} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Resultados e observações de tratamentos anteriores</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">&nbsp;</p>
            <textarea name="treatment_outcomes" rows={2} className={inputClass} />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-familia" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Contexto Familiar e Escolar</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Composição familiar</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">Pais, irmãos, quem mais vive com a criança</p>
            <textarea name="family_composition" rows={2} className={inputClass} />
          </div>
          <div>
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Rotina diária da criança</label>
            <p className="mt-0.5 text-[13px] text-ink-soft">&nbsp;</p>
            <textarea name="routine" rows={2} className={inputClass} />
          </div>
          <div className="lg:col-span-2">
            <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Situação escolar</label>
            <input name="school" className={inputClass} placeholder="Escola, série, professor de AEE" />
          </div>
        </div>
      </fieldset>

      <fieldset id="anamnese-prioridades" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">Prioridades da Família</legend>
        <div className="mt-3 flex flex-col gap-2">
          <label className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">
            O que a família considera como prioridade para tratar
          </label>
          <p className="text-xs text-ink-faint">
            Este texto fica disponível na hora de montar o PTS — garante que uma prioridade relatada pela família não se perca até o PDI.
          </p>
          <textarea name="family_priorities" rows={2} className={inputClass} />
        </div>
      </fieldset>

      <fieldset id="anamnese-apresentado" className={sectionClass}>
        <legend className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">O que foi apresentado à família</legend>
        <div className="mt-3 grid grid-cols-1 gap-2 text-sm text-ink lg:grid-cols-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="presented_pillars" /> Pilares do método e estrutura do serviço
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="presented_absence_policy" /> Prazos e política de faltas
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="presented_protocols" /> Protocolos utilizados (VB-MAPP, ABLLS-R, AFLS etc.)
          </label>
        </div>
      </fieldset>

      <div className="sticky bottom-3 z-10 flex flex-col gap-2 rounded-xl border border-paper-line-strong bg-paper/95 px-4 py-3 shadow-md backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="hidden text-xs text-ink-faint lg:inline">Atalho: Ctrl+Enter para salvar</span>
          <div className="flex items-center gap-4">
            <a href={returnHref} className="text-xs font-semibold text-ink-soft no-underline">
              Cancelar
            </a>
            <button type="submit" disabled={isPending} className="btn btn-primary">
              {isPending ? "Salvando…" : "Salvar e seguir para o TCLE"}
            </button>
          </div>
        </div>
        {error && <p className="text-xs text-status-negative-text">{error}</p>}
      </div>
    </form>
  );
}
