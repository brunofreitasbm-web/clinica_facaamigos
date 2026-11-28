import type { ReactNode } from "react";
import type { UrgencyBand } from "./queue-filters-pure";

/**
 * Em que ponto do funil o contato está. Só pré-cadastros (drafts) têm etapa;
 * o resto da fila (guia vencendo, falta etc.) fica com `null` e só responde
 * aos filtros de tipo/dono/busca.
 */
export type QueueStage = "docs" | "autorizacao" | "agendar" | "liberado";

export type WorkspaceItem = {
  id: string;
  category: string;
  categoryLabel: string;
  name: string;
  band: UrgencyBand;
  overdue: boolean;
  escalated: boolean;
  dueAt: string | null;
  /** Prazo curto já formatado no servidor ("hoje 18:00", "atrasado · ontem 14:00"). */
  dueText: string;
  ownerId: string | null;
  ownerName: string | null;
  stage: QueueStage | null;
  /** Só pré-cadastro: quantos documentos/dados ainda faltam. */
  missingCount: number | null;
  mine: boolean;
  /** Nome, telefone, detalhe, dados lidos, "falta <doc>" — sem acento, minúsculas. */
  haystack: string;
  /** Pré-cadastro com arquivos ainda não lidos: a IA lê ao abrir o contato. */
  readDraftId: string | null;
  /** Item empurrado para o final da fila porque não é relevante autorizar no momento */
  isPostponed?: boolean;
  /** Painel de detalhe, montado no servidor. */
  detail: ReactNode;
};
