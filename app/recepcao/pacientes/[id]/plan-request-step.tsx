"use client";

import { useRouter } from "next/navigation";
import { FilaNextStep } from "@/app/recepcao/fila/fila-next-step";
import { UndoToast, useUndoToast } from "@/app/recepcao/fila/undo-toast";
import { UNDO_SECONDS } from "@/app/recepcao/fila/undo-toast-pure";
import type { FilaItem } from "@/lib/fila/fila-model-pure";
import type { FilaDetail } from "@/lib/fila/fila-detail-pure";

/** Passo 1 no prontuário: o mesmo cartão "Próximo passo" da Fila de entrada, sem trocar de tela. */
export function PlanRequestStep({ item, detail }: { item: FilaItem; detail: FilaDetail }) {
  const router = useRouter();
  const undo = useUndoToast(UNDO_SECONDS, () => router.refresh());
  return (
    <>
      <FilaNextStep item={item} detail={detail} locked={false} onUndoable={undo.show} />
      <UndoToast toast={undo.toast} onUndo={undo.undo} onDismiss={undo.dismiss} />
    </>
  );
}
