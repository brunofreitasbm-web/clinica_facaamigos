"use client";

import { useState, useTransition } from "react";
import { pedirPagamentoAutomatico } from "./actions";

/** Ação única do contrato "Cartão recorrente por link": gera o link, avisa por e-mail e deixa copiar para o WhatsApp. */
export function PedirAutomatico({ contractId, ativo, liberado }: { contractId: string; ativo: boolean; liberado: boolean }) {
  const [pendente, startTransition] = useTransition();
  const [resultado, setResultado] = useState<{ link: string; enviadoPara: string | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  if (ativo) return <p className="mt-2 text-xs font-semibold" style={{ color: "var(--status-realizada)" }}>Pagamento automático ativo</p>;
  if (!liberado) return null;

  return (
    <div className="mt-2 text-left">
      <button
        type="button"
        className="btn btn-primary min-h-11 w-full text-xs"
        disabled={pendente}
        onClick={() => {
          setErro(null);
          setCopiado(false);
          startTransition(async () => {
            const r = await pedirPagamentoAutomatico(contractId);
            if (r.success) setResultado({ link: r.link, enviadoPara: r.enviadoPara });
            else setErro(r.error);
          });
        }}
      >
        {pendente ? "Gerando link…" : resultado ? "Gerar novo link" : "Pedir pagamento automático"}
      </button>
      {resultado && (
        <div className="mt-2 text-xs text-ink-soft">
          <p className="m-0">{resultado.enviadoPara ? `Link enviado para ${resultado.enviadoPara}. Vale 7 dias.` : "Sem e-mail no cadastro: copie o link e envie pelo WhatsApp. Vale 7 dias."}</p>
          <button
            type="button"
            className="btn min-h-11 mt-1 w-full text-xs"
            onClick={async () => {
              await navigator.clipboard.writeText(resultado.link);
              setCopiado(true);
            }}
          >
            {copiado ? "Link copiado" : "Copiar link"}
          </button>
        </div>
      )}
      {erro && (
        <p role="alert" className="mt-1 text-xs" style={{ color: "var(--status-falta)" }}>
          {erro}
        </p>
      )}
    </div>
  );
}
