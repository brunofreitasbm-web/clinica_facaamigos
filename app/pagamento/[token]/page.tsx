import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { lerPedido } from "@/lib/asaas/recorrente";
import { aceitar, cancelar } from "./actions";
import { BotaoAcao } from "./botao";

export const metadata: Metadata = { title: "Pagamento automático", robots: { index: false, follow: false } };
// Cada visita revalida o link (vence em 7 dias e pode ser cancelado).
export const dynamic = "force-dynamic";

const MENSAGENS = {
  inexistente: ["Link não encontrado", "Confira se o endereço está completo ou peça um novo link à clínica."],
  expirado: ["Este link venceu", "Peça um novo link à clínica. É rapidinho."],
  cancelado: ["Este link foi cancelado", "Se precisar, peça um novo link à clínica."],
} as const;

export default async function PagamentoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pedido = await lerPedido(token);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center">
      <Logo variant="vertical" height={96} />
      {pedido.situacao === "aberto" || pedido.situacao === "ja_aceito" ? (
        <div className="card w-full items-center gap-4 p-6">
          <h1 className="card-title m-0">{pedido.situacao === "aberto" ? "Pagamento automático" : "Pagamento automático ativo"}</h1>
          <p className="card-body m-0">{pedido.resumo}</p>
          {pedido.situacao === "aberto" ? (
            <BotaoAcao acao={aceitar} token={token} texto="Aceitar e escolher a forma" enviando="Abrindo…" primario />
          ) : (
            <>
              <p className="card-body m-0">Tudo certo. Os próximos meses são cobrados sozinhos.</p>
              <BotaoAcao acao={cancelar} token={token} texto="Cancelar pagamento automático" enviando="Cancelando…" />
            </>
          )}
        </div>
      ) : (
        <div className="card w-full items-center gap-2 p-6">
          <p className="card-title m-0">{MENSAGENS[pedido.situacao][0]}</p>
          <p className="card-body m-0">{MENSAGENS[pedido.situacao][1]}</p>
        </div>
      )}
    </main>
  );
}
