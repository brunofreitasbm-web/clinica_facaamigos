"use client";

import { useState, useTransition } from "react";
import { cobrarAvulso } from "./actions";

/** "Cobrar" avulso: valor e descrição, uma ação. Gera o boleto/PIX e avisa o responsável por WhatsApp. */
export function CobrarAvulso({ patientId }: { patientId: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, startTransition] = useTransition();
  const [feito, setFeito] = useState<{ link: string | null; avisado: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  if (!aberto) {
    return (
      <button type="button" className="btn min-h-11 text-xs" onClick={() => setAberto(true)}>
        Cobrar avulso
      </button>
    );
  }

  if (feito) {
    return (
      <div className="text-xs text-ink-soft">
        <p className="m-0 font-semibold text-ink">{feito.avisado ? "Cobrança criada e enviada por WhatsApp." : "Cobrança criada. Não deu para avisar por WhatsApp: copie o link e envie."}</p>
        <div className="mt-1 flex gap-2">
          {feito.link && (
            <button
              type="button"
              className="btn min-h-11 text-xs"
              onClick={async () => {
                await navigator.clipboard.writeText(feito.link!);
                setCopiado(true);
              }}
            >
              {copiado ? "Link copiado" : "Copiar link"}
            </button>
          )}
          <button type="button" className="btn min-h-11 text-xs" onClick={() => { setFeito(null); setAberto(false); setCopiado(false); }}>
            Fechar
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const dados = new FormData(e.currentTarget);
        setErro(null);
        startTransition(async () => {
          const r = await cobrarAvulso(patientId, String(dados.get("valor") ?? ""), String(dados.get("descricao") ?? ""));
          if (r.success) setFeito({ link: r.link, avisado: r.avisado });
          else setErro(r.error);
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
        Valor (R$)
        <input name="valor" inputMode="decimal" required autoFocus placeholder="150,00" className="input min-h-11 w-28" />
      </label>
      <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-semibold text-ink-faint">
        Motivo
        <input name="descricao" placeholder="Consulta, avaliação…" maxLength={120} className="input min-h-11" />
      </label>
      <button type="submit" className="btn btn-primary min-h-11 text-xs" disabled={pendente}>
        {pendente ? "Cobrando…" : "Cobrar"}
      </button>
      {erro && (
        <p role="alert" className="m-0 w-full text-xs" style={{ color: "var(--status-falta)" }}>
          {erro}
        </p>
      )}
    </form>
  );
}
