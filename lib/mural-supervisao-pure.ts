// lib/mural-supervisao-pure.ts
// Regras puras do painel unificado do Mural da Família (Gestão & Supervisão):
// classificação de postagens (publicadas vs. não publicadas), ordenação de
// documentos enviados por urgência e KPIs com comparativo mensal (regra 1).
// Sem dependência de React ou Supabase, para rodar em `node --test`.

import { belemMonthKey } from "./enquetes-painel-pure.ts";

export type MuralTab = "postagens" | "enquetes" | "nps" | "envios";

const VALID_TABS: readonly MuralTab[] = ["postagens", "enquetes", "nps", "envios"];

export function parseMuralTab(raw: string | undefined | null): MuralTab {
  if (!raw) return "postagens";
  const normalized = raw.trim().toLowerCase();
  return (VALID_TABS as readonly string[]).includes(normalized) ? (normalized as MuralTab) : "postagens";
}

export type BroadcastPublicationState = "publicada" | "nao_publicada";

export function isBroadcastPublished(item: {
  status: "agendada" | "publicada" | "pausada";
  published_at: string | null;
  track_position: number | null;
}): boolean {
  if (item.status === "publicada") return true;
  return item.track_position !== null && item.published_at !== null;
}

export type FamilyDocumentItem = {
  id: string;
  patientId: string;
  patientName: string;
  category: string;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  uploadedAt: string;
  reviewedAt: string | null;
  reviewedByName: string | null;
  uploadedByName?: string | null;
};

export type FamilyPhotoItem = {
  patientId: string;
  patientName: string;
  photoUpdatedAt: string;
};

/**
 * Ordena documentos recebidos das famílias por urgência de conferência:
 * 1) Não conferidos primeiro, do mais antigo para o mais recente (evita acúmulo).
 * 2) Conferidos depois, do mais recente para o mais antigo.
 */
export function sortReceivedFamilyDocuments(docs: readonly FamilyDocumentItem[]): FamilyDocumentItem[] {
  return [...docs].sort((a, b) => {
    const aReviewed = a.reviewedAt !== null;
    const bReviewed = b.reviewedAt !== null;
    if (aReviewed !== bReviewed) return aReviewed ? 1 : -1;
    if (!aReviewed) return a.uploadedAt.localeCompare(b.uploadedAt);
    return b.uploadedAt.localeCompare(a.uploadedAt);
  });
}

export type MuralKpis = {
  postsPublishedMonth: number;
  postsPublishedPrevMonth: number;
  postsUnpublishedCount: number;
  docsReceivedMonth: number;
  docsReceivedPrevMonth: number;
  docsPendingReviewCount: number;
  docsSentMonth: number;
  docsSentPrevMonth: number;
  photosCount: number;
  activePatientsCount: number;
  photoCoveragePct: number;
};

function previousMonthKey(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function computeMuralKpis(input: {
  broadcasts: readonly {
    status: "agendada" | "publicada" | "pausada";
    published_at: string | null;
    track_position: number | null;
  }[];
  receivedDocs: readonly { uploadedAt: string; reviewedAt: string | null }[];
  sentDocs: readonly { uploadedAt: string }[];
  photosCount: number;
  activePatientsCount: number;
  now: Date;
}): MuralKpis {
  const thisMonth = belemMonthKey(input.now);
  const lastMonth = previousMonthKey(thisMonth);

  let postsPublishedMonth = 0;
  let postsPublishedPrevMonth = 0;
  let postsUnpublishedCount = 0;

  for (const b of input.broadcasts) {
    if (!isBroadcastPublished(b)) {
      postsUnpublishedCount += 1;
      continue;
    }
    if (!b.published_at) continue;
    const key = belemMonthKey(b.published_at);
    if (key === thisMonth) postsPublishedMonth += 1;
    else if (key === lastMonth) postsPublishedPrevMonth += 1;
  }

  let docsReceivedMonth = 0;
  let docsReceivedPrevMonth = 0;
  let docsPendingReviewCount = 0;

  for (const d of input.receivedDocs) {
    if (d.reviewedAt === null) docsPendingReviewCount += 1;
    const key = belemMonthKey(d.uploadedAt);
    if (key === thisMonth) docsReceivedMonth += 1;
    else if (key === lastMonth) docsReceivedPrevMonth += 1;
  }

  let docsSentMonth = 0;
  let docsSentPrevMonth = 0;

  for (const d of input.sentDocs) {
    const key = belemMonthKey(d.uploadedAt);
    if (key === thisMonth) docsSentMonth += 1;
    else if (key === lastMonth) docsSentPrevMonth += 1;
  }

  const photoCoveragePct =
    input.activePatientsCount > 0 ? Math.min(100, Math.round((input.photosCount / input.activePatientsCount) * 100)) : 0;

  return {
    postsPublishedMonth,
    postsPublishedPrevMonth,
    postsUnpublishedCount,
    docsReceivedMonth,
    docsReceivedPrevMonth,
    docsPendingReviewCount,
    docsSentMonth,
    docsSentPrevMonth,
    photosCount: input.photosCount,
    activePatientsCount: input.activePatientsCount,
    photoCoveragePct,
  };
}
