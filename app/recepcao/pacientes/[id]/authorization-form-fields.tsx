"use client";

// Campos do formulário de guia/autorização — compartilhados entre o passo 3
// do checklist de onboarding e a seção fixa "Guias" (sempre visível, inclusive
// para pacientes já ativos). Ambos usam a mesma Server Action
// `registerAuthorization` (./stage-actions.ts).
//
// Uma guia pode autorizar mais de um procedimento (ex.: fono + psicologia na
// mesma guia), cada um com sua própria quantidade de sessões — por isso os
// campos de procedimento/sessões são uma lista repetível (procedure_code[] /
// sessions_authorized[]), enquanto convênio, número da guia e vigência valem
// pra guia como um todo. A action grava uma linha em `authorizations` por
// procedimento, todas com o mesmo guide_number.
//
// O código do procedimento vem do catálogo de preços do convênio escolhido
// (insurer_price_tables, ver /gestor/cadastros/convenios/[id]/precos) em vez
// de texto livre — assim bate com o `procedure_code` que os Tipos de
// Atendimento usam pra achar a guia certa na agenda (ver
// app/recepcao/agenda/actions.ts). Se o convênio ainda não tiver catálogo
// cadastrado, cai pra texto livre pra não travar a recepção.
import { useState } from "react";

export type InsurerOption = {
  id: string;
  name: string;
  procedures: { code: string; name: string }[];
};

export type AuthorizationInitial = {
  insurerId: string;
  guideNumber: string;
  procedures: { code: string; sessions: string }[];
  validFrom: string;
  validTo: string;
  password: string;
  passwordValidUntil: string;
  cid: string;
};

const LABEL = "flex flex-col gap-1 text-sm font-medium text-ink-soft";

export function AuthorizationFormFields({
  insurers,
  initial,
  hideSharedCheckbox,
}: {
  insurers: InsurerOption[] | null;
  initial?: AuthorizationInitial;
  hideSharedCheckbox?: boolean;
}) {
  const [procedureRows, setProcedureRows] = useState(() => (initial?.procedures.length ? initial.procedures.map((_, i) => i) : [0]));
  const [selectedInsurerId, setSelectedInsurerId] = useState(initial?.insurerId ?? "");

  const selectedInsurer = (insurers ?? []).find((i) => i.id === selectedInsurerId);
  const catalog = selectedInsurer?.procedures ?? [];

  return (
    <>
      <label className={LABEL}>
        Plano de Saúde
        <select
          name="insurer_id"
          required
          className="input"
          value={selectedInsurerId}
          onChange={(e) => setSelectedInsurerId(e.target.value)}
        >
          <option value="">Selecione...</option>
          {(insurers ?? []).map((i) => (
            <option key={i.id} value={i.id}>{i.name}</option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Número da guia
        <input type="text" name="guide_number" defaultValue={initial?.guideNumber} className="input" />
      </label>
      {!hideSharedCheckbox && (
        <label className="flex items-center gap-2 text-xs text-ink-faint">
          <input type="checkbox" name="confirm_shared_guide" />
          Guia compartilhada com outro paciente — confirmo
        </label>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink-soft">Procedimento e sessões autorizadas</span>
        {procedureRows.map((rowId, index) => (
          <div key={rowId} className="flex items-center gap-2">
            {catalog.length > 0 ? (
              <select name="procedure_code" required aria-label="Procedimento" defaultValue={initial?.procedures[rowId]?.code ?? ""} className="input flex-1">
                <option value="">Selecione o procedimento...</option>
                {/* Código lido da guia fora do catálogo do plano continua selecionável. */}
                {initial?.procedures[rowId]?.code && !catalog.some((p) => p.code === initial.procedures[rowId].code) && (
                  <option value={initial.procedures[rowId].code}>{initial.procedures[rowId].code}</option>
                )}
                {catalog.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                name="procedure_code"
                required
                placeholder="Código do procedimento"
                aria-label="Código do procedimento"
                defaultValue={initial?.procedures[rowId]?.code}
                className="input flex-1"
              />
            )}
            <input
              type="number"
              name="sessions_authorized"
              required
              placeholder="Sessões"
              aria-label="Sessões autorizadas"
              min={1}
              defaultValue={initial?.procedures[rowId]?.sessions}
              className="input flex-1"
            />
            {procedureRows.length > 1 && (
              <button
                type="button"
                aria-label="Remover procedimento"
                className="text-xs text-ink-faint underline"
                onClick={() => setProcedureRows((rows) => rows.filter((id) => id !== rowId))}
              >
                Remover
              </button>
            )}
            {index === procedureRows.length - 1 && (
              <button
                type="button"
                className="text-xs text-chart underline"
                onClick={() => setProcedureRows((rows) => [...rows, Date.now()])}
              >
                + Procedimento
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Vigência de
          <input type="date" name="valid_from" required defaultValue={initial?.validFrom} className="input" />
        </label>
        <label className={LABEL}>
          Vigência até
          <input type="date" name="valid_to" required defaultValue={initial?.validTo} className="input" />
        </label>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-ink-soft">Mais campos (senha e CID)</summary>
        <div className="mt-2 flex flex-col gap-2">
          <label className={LABEL}>
            Senha de autorização
            <input type="text" name="authorization_password" defaultValue={initial?.password} className="input" />
          </label>
          <label className={LABEL}>
            Validade da senha
            <input type="date" name="password_valid_until" defaultValue={initial?.passwordValidUntil} className="input" />
          </label>
          <label className={LABEL}>
            CID
            <input type="text" name="cid" defaultValue={initial?.cid} className="input" />
          </label>
        </div>
      </details>
    </>
  );
}
