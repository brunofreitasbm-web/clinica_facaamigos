"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { salvarNotaFiscal } from "./actions";

type Config = {
  codigo_servico: string;
  opcao_simples: string;
  municipio_ibge: string;
  serie: string;
  certificado_titular: string;
  certificado_validade: string;
  emitir_automatico: boolean;
  aliquota_simples: number | null;
  codigo_municipal: string | null;
  codigo_nbs: string | null;
  descricao_servico: string | null;
};

const ROTULO = "flex flex-col gap-1 text-xs font-semibold text-ink-faint";

export function NotaFiscalForm({ config }: { config: Config | null }) {
  const [salvando, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  // onSubmit em vez de action={}: um erro não apaga o que a pessoa já preencheu.
  function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    setAviso(null);
    startTransition(async () => {
      const r = await salvarNotaFiscal(dados);
      setAviso(r.success ? { ok: true, texto: "Dados salvos." } : { ok: false, texto: r.error });
    });
  }

  return (
    <form onSubmit={salvar} className="flex max-w-xl flex-col gap-4">
      <p className="text-sm">
        {config
          ? `Certificado: ${config.certificado_titular}, vence em ${config.certificado_validade.split("-").reverse().join("/")}.`
          : "Nenhum certificado enviado."}
      </p>
      <label className={ROTULO}>
        {config ? "Trocar certificado A1 (opcional)" : "Certificado A1 (.pfx ou .p12)"}
        <input type="file" name="certificado" accept=".pfx,.p12" required={!config} className="input" />
      </label>
      <label className={ROTULO}>
        Senha do certificado
        <input type="password" name="senha" autoComplete="new-password" required={!config} className="input" />
      </label>
      <label className={ROTULO}>
        Código de serviço (6 dígitos, informado pelo contador)
        <input name="codigo_servico" inputMode="numeric" defaultValue={config?.codigo_servico} required className="input" />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={ROTULO}>
          Código municipal (3 dígitos)
          <input name="codigo_municipal" inputMode="numeric" placeholder="Ex.: 001" defaultValue={config?.codigo_municipal ?? ""} className="input" />
        </label>
        <label className={ROTULO}>
          Código NBS (9 dígitos)
          <input name="codigo_nbs" inputMode="numeric" placeholder="Ex.: 1.2301.92.00" defaultValue={config?.codigo_nbs ?? ""} className="input" />
        </label>
      </div>
      <label className={ROTULO}>
        Descrição do serviço que sai na nota
        <input name="descricao_servico" maxLength={255} defaultValue={config?.descricao_servico ?? ""} className="input" />
      </label>
      <label className={ROTULO}>
        Regime tributário
        <select name="opcao_simples" defaultValue={config?.opcao_simples ?? ""} required className="input">
          <option value="" disabled>Escolha</option>
          <option value="3">Simples Nacional (ME ou EPP)</option>
          <option value="1">Não optante pelo Simples</option>
        </select>
      </label>
      <label className={ROTULO}>
        Alíquota do Simples (%), informada pelo contador
        <input name="aliquota_simples" inputMode="decimal" placeholder="Ex.: 6,00" defaultValue={config?.aliquota_simples?.toFixed(2).replace(".", ",") ?? ""} className="input" />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={ROTULO}>
          Código IBGE do município (Belém: 1501402)
          <input name="municipio_ibge" inputMode="numeric" defaultValue={config?.municipio_ibge ?? "1501402"} required className="input" />
        </label>
        <label className={ROTULO}>
          Série da nota
          <input name="serie" inputMode="numeric" defaultValue={config?.serie ?? "1"} required className="input" />
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="emitir_automatico" defaultChecked={config?.emitir_automatico ?? false} className="mt-1 h-5 w-5" />
        <span>
          Emitir a nota sozinha quando a mensalidade for paga
          <span className="block text-xs text-ink-faint">Só vale para plano particular. Se a nota falhar, a supervisão vê o motivo e tenta de novo.</span>
        </span>
      </label>
      <p className="text-xs text-ink-faint">
        O CNPJ vem de <Link href="/gestor/configuracoes/dados-da-clinica" className="underline">Dados da Clínica</Link>.
      </p>
      {aviso && (
        <p role="alert" className="text-sm" style={{ color: aviso.ok ? "var(--status-realizada)" : "var(--status-falta)" }}>
          {aviso.texto}
        </p>
      )}
      <div>
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </form>
  );
}
