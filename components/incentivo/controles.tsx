"use client";

import type { ReactNode } from "react";
import { alternarPaciente, definirPessoaDaFuncao, definirResponsavel } from "@/app/gestor/incentivo/actions";

/** Marca ou tira o paciente do programa com um toque: salva na hora, sem botão de confirmar. */
export function CheckPaciente({ pacienteId, nome, marcado }: { pacienteId: string; nome: string; marcado: boolean }) {
  return (
    <form action={alternarPaciente} className="flex items-center">
      <input type="hidden" name="patient_id" value={pacienteId} />
      <input type="hidden" name="marcar" value={String(!marcado)} />
      <label className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-3">
        <input
          key={String(marcado)}
          type="checkbox"
          defaultChecked={marcado}
          aria-label={`${nome} está no programa de incentivo`}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          style={{ width: 24, height: 24, accentColor: "var(--color-accent)" }}
        />
        <span className="font-semibold">{nome}</span>
      </label>
    </form>
  );
}

export interface Opcao {
  id: string;
  nome: string;
}

function SeletorAuto({ action, escondidos, atual, opcoes, rotulo }: {
  action: (form: FormData) => Promise<void>;
  escondidos: Record<string, string>;
  atual: string;
  opcoes: Opcao[];
  rotulo: ReactNode;
}) {
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {Object.entries(escondidos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-ink-faint">{rotulo}</span>
        <select
          key={atual}
          name="profile_id"
          defaultValue={atual}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          className="input"
          style={{ minHeight: 44 }}
        >
          <option value="">Ninguém</option>
          {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
      </label>
    </form>
  );
}

export function PessoaDaFuncao({ roleId, atual, opcoes, rotulo }: { roleId: string; atual: string; opcoes: Opcao[]; rotulo: string }) {
  return <SeletorAuto action={definirPessoaDaFuncao} escondidos={{ role_id: roleId }} atual={atual} opcoes={opcoes} rotulo={rotulo} />;
}

export function ResponsavelDoPaciente({ marcacaoId, roleId, atual, opcoes, rotulo }: { marcacaoId: string; roleId: string; atual: string; opcoes: Opcao[]; rotulo: string }) {
  return <SeletorAuto action={definirResponsavel} escondidos={{ enrollment_id: marcacaoId, role_id: roleId }} atual={atual} opcoes={opcoes} rotulo={rotulo} />;
}
