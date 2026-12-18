"use client";

import { useState, useTransition } from "react";
import { conectarAsaas, definirAceiteRecorrente } from "./actions";

type Config = { ambiente: string; multa: number; juros: number; conta: string | null; aceite: boolean };

const ROTULO = "flex flex-col gap-1 text-xs font-semibold text-ink-faint";

export function CobrancaForm({ config }: { config: Config | null }) {
  const [salvando, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  // onSubmit em vez de action={}: um erro não apaga o que a pessoa já preencheu.
  function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    setAviso(null);
    startTransition(async () => {
      const r = await conectarAsaas(dados);
      setAviso(r.success ? { ok: true, texto: "Conectado. Boletos e baixas automáticas ativos." } : { ok: false, texto: r.error });
    });
  }

  const [aceite, setAceite] = useState(config?.aceite ?? false);
  const [, trocarAceite] = useTransition();

  return (
    <form onSubmit={salvar} className="mt-4 flex max-w-xl flex-col gap-4">
      <p className="text-sm">{config ? `Conectado à conta ${config.conta ?? "Asaas"} (${config.ambiente === "SANDBOX" ? "teste" : "produção"}).` : "Asaas ainda não conectado."}</p>
      <label className={ROTULO}>
        {config ? "Trocar chave de API (opcional)" : "Chave de API do Asaas"}
        <input type="password" name="apiKey" autoComplete="off" required={!config} placeholder="$aact_..." className="input" />
      </label>
      <label className={ROTULO}>
        Ambiente
        <select name="ambiente" defaultValue={config?.ambiente ?? "SANDBOX"} className="input">
          <option value="SANDBOX">Teste (sandbox): boletos sem valor real</option>
          <option value="PRODUCAO">Produção: cobra de verdade</option>
        </select>
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={ROTULO}>
          Multa por atraso (% — máx. 2)
          <input name="multa" inputMode="decimal" defaultValue={config?.multa ?? 2} required className="input" />
        </label>
        <label className={ROTULO}>
          Juros ao mês (% — máx. 1)
          <input name="juros" inputMode="decimal" defaultValue={config?.juros ?? 1} required className="input" />
        </label>
      </div>
      {config && (
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={aceite}
            className="mt-1"
            onChange={(e) => {
              const ligar = e.target.checked;
              setAceite(ligar);
              trocarAceite(async () => {
                const r = await definirAceiteRecorrente(ligar);
                if (!r.success) {
                  setAceite(!ligar);
                  setAviso({ ok: false, texto: r.error });
                }
              });
            }}
          />
          <span>
            Oferecer pagamento automático por link
            <span className="block text-xs text-ink-soft">A família escolhe cartão ou PIX Automático e as mensalidades passam a ser cobradas sozinhas.</span>
          </span>
        </label>
      )}
      {aviso && (
        <p role="alert" className="text-sm" style={{ color: aviso.ok ? "var(--status-realizada)" : "var(--status-falta)" }}>
          {aviso.texto}
        </p>
      )}
      <div>
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={salvando}>
          {salvando ? "Conectando…" : config ? "Salvar e testar" : "Conectar e testar"}
        </button>
      </div>
    </form>
  );
}
