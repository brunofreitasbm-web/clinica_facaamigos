"use client";

import { useState, useTransition } from "react";
import { salvarMensalidadeParticular } from "./actions";

type Config = { invoice_day: number; desconto_pct: number | null; desconto_ate_dia: number | null } | null;

const ROTULO = "flex flex-col gap-1 text-xs font-semibold text-ink-faint";

export function MensalidadeForm({ config }: { config: Config }) {
  const [salvando, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [vencimento, setVencimento] = useState(config?.invoice_day ?? 10);
  const [pct, setPct] = useState(config?.desconto_pct ? String(config.desconto_pct) : "");
  const [limite, setLimite] = useState(config?.desconto_ate_dia ? String(config.desconto_ate_dia) : "");

  function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    setAviso(null);
    startTransition(async () => {
      const r = await salvarMensalidadeParticular(dados);
      setAviso(r.success ? { ok: true, texto: "Salvo. Vale para as próximas mensalidades geradas." } : { ok: false, texto: r.error });
    });
  }

  const resumo =
    pct && limite
      ? `Vence todo dia ${vencimento}. Quem pagar até o dia ${limite} ganha ${pct}% de desconto.`
      : `Vence todo dia ${vencimento}, sem desconto.`;

  return (
    <form onSubmit={salvar} className="flex max-w-xl flex-col gap-4">
      <label className={ROTULO}>
        Dia do vencimento
        <input name="invoice_day" type="number" min={1} max={31} required value={vencimento} onChange={(e) => setVencimento(Number(e.target.value))} className="input" />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={ROTULO}>
          Desconto de pontualidade (%)
          <input name="desconto_pct" inputMode="decimal" placeholder="Ex.: 5" value={pct} onChange={(e) => setPct(e.target.value)} className="input" />
        </label>
        <label className={ROTULO}>
          Pagar até o dia
          <input name="desconto_ate_dia" type="number" min={1} max={31} placeholder="Ex.: 5" value={limite} onChange={(e) => setLimite(e.target.value)} className="input" />
        </label>
      </div>
      <p className="text-sm text-ink-soft">{resumo}</p>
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
