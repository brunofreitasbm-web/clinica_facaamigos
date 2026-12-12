import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { loadAuthorizationsBoard } from "@/lib/autorizacoes/load-board";
import { loadFila } from "@/lib/fila/load-fila";
import { intakeRows } from "@/lib/autorizacoes/intake-pure";
import { createClient } from "@/lib/supabase/server";
import { AutorizacoesWorkspace } from "./autorizacoes-workspace";

export const dynamic = "force-dynamic";

/**
 * Autorizações: todos os pacientes dos planos que o robô do portal atende, a situação da guia de cada
 * terapia e o próximo passo (renovar, mandar pelo robô, confirmar, registrar a resposta do plano).
 * Cadastro novo do plano também entra: paciente sem guia na lista e contato do WhatsApp na etapa da guia em
 * "Cadastros novos" (lib/autorizacoes/intake-pure.ts); a Fila de entrada continua com eles. Regras: lib/autorizacoes/board-pure.ts.
 */
export default async function AutorizacoesPage({
  searchParams,
}: {
  // ?paciente=<id>: abre direto no paciente (links de outras telas).
  searchParams: Promise<{ paciente?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.paciente) ? params.paciente[0] : params.paciente;
  // Quadro e Fila de entrada em paralelo; se a Fila falhar, a aba de cadastros novos só não aparece.
  const [board, fila] = await Promise.all([
    loadAuthorizationsBoard(),
    createClient()
      .then((db) => loadFila(db))
      .catch(() => null),
  ]);

  return (
    <main className="flex flex-1 flex-col">
      <PageHeader
        axisLabel="Recepção"
        title="Autorizações"
        description={`Guias dos pacientes ${board.insurerLabel}, renovação e envio pelo robô.`}
      />
      <PageContainer className="gap-4">
        <AutorizacoesWorkspace
          items={board.items}
          therapyNames={board.therapyNames}
          agentOnline={board.agentOnline}
          today={board.today}
          initialPatientId={requested ?? null}
          intake={fila ? intakeRows(fila.items) : []}
        />
      </PageContainer>
    </main>
  );
}
