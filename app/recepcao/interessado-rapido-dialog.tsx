"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createInteressadoAction, listIntakeOptions } from "./actions";
import { PLAN_CHOICE_PARTICULAR } from "@/lib/plan-choice-pure";
import { SpecialtyChips, type SpecialtyOption } from "@/components/specialty-chips";
import { extractLeadInfoFromChat, registerLeadAsInteressado } from "./atendimento/actions";
import { Sparkles, Loader2 } from "lucide-react";
import { useToast } from "@/components/toast-provider";

export function InteressadoRapidoDialog({
  isOpen: externalOpen,
  onOpenChange,
  hideTriggerButton = false,
  conversationId = null,
  triggerClassName,
  triggerContent,
}: {
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTriggerButton?: boolean;
  conversationId?: string | null;
  /** Estilo do botão gatilho (padrão: botão secundário da barra da recepção). */
  triggerClassName?: string;
  /** Conteúdo do botão gatilho (padrão: "+ Novo paciente"). */
  triggerContent?: React.ReactNode;
} = {}) {
  const router = useRouter();
  const { toast } = useToast();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = (val: boolean) => {
    setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [loading, setLoading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionDone, setExtractionDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianRelationship, setGuardianRelationship] = useState("Mãe");
  const [origin, setOrigin] = useState("WhatsApp");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [planChoice, setPlanChoice] = useState("");
  const [specialtyOptions, setSpecialtyOptions] = useState<SpecialtyOption[]>([]);
  const [privateSpecialties, setPrivateSpecialties] = useState<string[]>([]);
  const [insurers, setInsurers] = useState<{ id: string; name: string }[]>([]);

  // Convênios só quando o modal abre: os 5 pontos que o usam não precisam buscar nada.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listIntakeOptions()
      .then((options) => {
        if (cancelled) return;
        setInsurers(options.insurers);
        setSpecialtyOptions(options.specialties);
      })
      .catch(() => {
        if (!cancelled) setInsurers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleExtractData = useCallback(async (convId: string) => {
    setIsExtracting(true);
    setExtractionDone(false);
    try {
      const res = await extractLeadInfoFromChat(convId);
      if (res.success && res.data) {
        if (res.data.fullName) setFullName(res.data.fullName);
        if (res.data.birthDate) setBirthDate(res.data.birthDate);
        if (res.data.guardianName) setGuardianName(res.data.guardianName);
        if (res.data.guardianPhone) setGuardianPhone(res.data.guardianPhone);
        if (res.data.guardianEmail) setGuardianEmail(res.data.guardianEmail);
        if (res.data.guardianRelationship) setGuardianRelationship(res.data.guardianRelationship);
        if (res.data.origin) setOrigin(res.data.origin);
        if (res.data.chiefComplaint) setChiefComplaint(res.data.chiefComplaint);
        setExtractionDone(true);
      }
    } catch (err) {
      console.error("Erro na extração de dados do chat:", err);
    } finally {
      setIsExtracting(false);
    }
  }, []);

  useEffect(() => {
    if (open && conversationId) {
      handleExtractData(conversationId);
    }
  }, [open, conversationId, handleExtractData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (planChoice === PLAN_CHOICE_PARTICULAR && privateSpecialties.length === 0) {
      setError("Marque o que o paciente fechou.");
      return;
    }
    setLoading(true);
    setError(null);

    const input = {
      fullName,
      birthDate,
      guardianName,
      guardianPhone,
      guardianEmail,
      guardianRelationship,
      origin,
      chiefComplaint: chiefComplaint || undefined,
      planChoice,
      privateSpecialties: planChoice === PLAN_CHOICE_PARTICULAR ? privateSpecialties : undefined,
    };

    const res = conversationId
      ? await registerLeadAsInteressado(conversationId, input)
      : await createInteressadoAction(input);

    setLoading(false);

    if (!res.success) {
      setError(res.error || "Erro ao cadastrar interessado.");
      return;
    }

    if ("documentsTransferred" in res) {
      const { warning, documentsTransferred } = res as unknown as { warning: string | null; documentsTransferred: number };
      if (warning) toast(warning, "info");
      else if (documentsTransferred > 0) {
        toast(`${documentsTransferred} arquivo(s) da conversa anexado(s) ao prontuário.`, "success");
      }
    }

    setFullName("");
    setBirthDate("");
    setGuardianName("");
    setGuardianPhone("");
    setGuardianEmail("");
    setChiefComplaint("");
    setPlanChoice("");
    setPrivateSpecialties([]);
    setOpen(false);

    // Aviso que não impede o cadastro (ex.: plano não gravado): a recepção vê o que fazer.
    if (res.success && res.error) toast(res.error, "info");

    // Quem é cadastrado aqui já é paciente: abre o prontuário, onde se anexam os documentos recebidos.
    if (res.patientId) {
      router.push(`/recepcao/pacientes/${res.patientId}`);
    } else {
      router.refresh();
    }
  };

  return (
    <>
      {!hideTriggerButton && (
        <button
          type="button"
          aria-label="Novo paciente"
          onClick={() => setOpen(true)}
          className={
            triggerClassName ??
            "inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-2xs transition-all hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2 cursor-pointer"
          }
        >
          {triggerContent ?? "+ Novo paciente"}
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl p-6 shadow-2xl transition-all"
            style={{ background: "var(--color-surface, #ffffff)", color: "var(--color-ink, #0f172a)" }}
          >
            <div className="mb-4 flex items-center justify-between border-b pb-3">
              <div>
                <h3 style={{ fontFamily: "var(--font-heading)" }} className="text-lg font-bold flex items-center gap-2">
                  Novo paciente
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-neutral-400 hover:text-neutral-600"
              >
                ✕
              </button>
            </div>

            {conversationId && (
              <div className="mb-4 flex items-center justify-between rounded-lg border border-indigo-100 bg-indigo-50/80 p-3 text-xs text-indigo-900 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
                <div className="flex items-center gap-2 min-w-0">
                  {isExtracting ? (
                    <Loader2 size={16} className="animate-spin shrink-0 text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    <Sparkles size={16} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                  )}
                  <span className="truncate">
                    {isExtracting
                      ? "Analisando histórico da conversa com IA..."
                      : extractionDone
                      ? "Dados preenchidos automaticamente a partir do chat!"
                      : "Conversa do WhatsApp identificada."}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() => handleExtractData(conversationId)}
                  className="ml-2 inline-flex shrink-0 items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles size={12} />
                  <span>Reextrair</span>
                </button>
              </div>
            )}

            {error && (
              <div className="mb-4 rounded-md bg-red-50 p-3 text-xs text-red-700 border border-red-200">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700">
                  Nome da Criança / Paciente <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Gabriel Silva"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700">
                    Data de Nascimento <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700">
                    Origem do Paciente
                  </label>
                  <select
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Instagram">Instagram</option>
                    <option value="Google">Google / Site</option>
                    <option value="Indicação">Indicação</option>
                    <option value="Plano de Saúde">Plano de Saúde</option>
                    <option value="Passante / Presencial">Passante / Presencial</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="novo-paciente-plano" className="block text-xs font-medium text-neutral-700">
                  Plano <span className="text-red-500">*</span>
                </label>
                <select
                  id="novo-paciente-plano"
                  required
                  value={planChoice}
                  onChange={(e) => setPlanChoice(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="" disabled>
                    Escolha Particular ou o convênio
                  </option>
                  <option value={PLAN_CHOICE_PARTICULAR}>Particular</option>
                  {insurers.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>

              {planChoice === PLAN_CHOICE_PARTICULAR && (
                <SpecialtyChips options={specialtyOptions} selected={privateSpecialties} onChange={setPrivateSpecialties} />
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700">
                    Nome do Responsável <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Maria Silva"
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700">
                    Telefone / WhatsApp <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="(11) 99999-9999"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700">E-mail do Responsável</label>
                <input
                  type="email"
                  placeholder="responsavel@email.com"
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700">
                  Queixa Principal / Motivo da Procura
                </label>
                <textarea
                  rows={2}
                  placeholder="Ex: Suspeita de TEA, atraso na fala..."
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-md border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-md bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                >
                  {loading ? "Salvando..." : "Cadastrar Paciente"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
