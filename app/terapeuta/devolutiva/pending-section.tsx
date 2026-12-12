import { getPendingDevolutivas } from "./pending";
import { PendingList } from "./pending-list";

/** Fila na home do terapeuta: crianças com avaliação concluída esperando a devolutiva. Vazia, não aparece. */
export async function PendingDevolutivasSection() {
  const rows = await getPendingDevolutivas();
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="devolutivas-pendentes">
      <h6 id="devolutivas-pendentes" style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
        Devolutiva pendente
      </h6>
      <PendingList rows={rows} />
    </section>
  );
}
