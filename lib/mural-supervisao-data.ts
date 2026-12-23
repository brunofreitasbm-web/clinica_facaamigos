// lib/mural-supervisao-data.ts
// Loader server-side único do módulo Mural da Família (`/gestor/mural` e `/supervisao/mural`).
// Todas as consultas independentes correm em paralelo via Promise.all (regra 6).

import { createClient } from "@/lib/supabase/server";
import { nextTuesdayAt10 } from "@/lib/mural-broadcast-pure";
import { participationComparison, pollSummary } from "@/lib/mural-poll-pure";
import { buildPollPanel, type PollPanel, type PollVote, type PublishedPoll } from "@/lib/enquetes-painel-pure";
import {
  computeMuralKpis,
  isBroadcastPublished,
  sortReceivedFamilyDocuments,
  type FamilyDocumentItem,
  type FamilyPhotoItem,
  type MuralKpis,
} from "@/lib/mural-supervisao-pure";
import { loadExternalNpsData, type ExternalNpsData } from "@/lib/nps-external-data";

const BROADCAST_LIMIT = 60;
const RECEIVED_DOCS_LIMIT = 80;
const SENT_DOCS_LIMIT = 60;
const PHOTOS_LIMIT = 80;

export type MuralBroadcastItem = {
  id: string;
  body: string;
  scheduled_for: string;
  status: "agendada" | "publicada" | "pausada";
  published_at: string | null;
  poll_options: string[] | null;
  /** Número na trilha de boas-vindas; nulo = calendário geral (por data). */
  track_position: number | null;
  /** Dias depois do post anterior da trilha. */
  track_gap_days: number | null;
  delivered: number;
  emailed: number;
  published: boolean;
  /** Placar da enquete já publicada; nulo para recado comum ou enquete ainda não publicada. */
  poll: {
    rows: { label: string; votes: number; pct: number }[];
    total: number;
    participationPct: number;
    comparison: string;
  } | null;
};

export type MuralPatientOption = { id: string; fullName: string };

export type MuralSupervisaoData = {
  calendarItems: MuralBroadcastItem[];
  trackItems: MuralBroadcastItem[];
  defaultWhen: string;
  pollPanel: PollPanel;
  unpublishedPolls: MuralBroadcastItem[];
  receivedDocs: FamilyDocumentItem[];
  sentDocs: FamilyDocumentItem[];
  photos: FamilyPhotoItem[];
  patients: MuralPatientOption[];
  kpis: MuralKpis;
  nps: ExternalNpsData;
};

type RawBroadcast = {
  id: string;
  body: string;
  scheduled_for: string;
  status: "agendada" | "publicada" | "pausada";
  published_at: string | null;
  poll_options: string[] | null;
  track_position: number | null;
  track_gap_days: number | null;
};

type RawDocumentRow = {
  id: string;
  patient_id: string;
  category: string;
  note: string | null;
  original_name: string | null;
  mime_type: string | null;
  uploaded_at: string;
  reviewed_at: string | null;
  patients: { full_name: string } | { full_name: string }[] | null;
  reviewer?: { full_name: string } | { full_name: string }[] | null;
  uploader?: { full_name: string } | { full_name: string }[] | null;
};

function firstRel<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/** "2027-01-12T10:00" no horário de Belém (UTC-3), para o campo de data e hora. */
function toBelemInput(d: Date): string {
  return new Date(d.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export async function loadMuralSupervisaoData(): Promise<MuralSupervisaoData> {
  const supabase = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const now = new Date();

  const [
    { data: broadcastRows },
    { data: deliveryCounts },
    { data: pollVoteRows },
    { data: receivedDocRows },
    { data: sentDocRows },
    { data: photoRows },
    { data: activePatientRows },
    nps,
  ] = await Promise.all([
    db
      .from("family_broadcasts")
      .select("id, body, scheduled_for, status, published_at, poll_options, track_position, track_gap_days")
      .order("scheduled_for", { ascending: true })
      .limit(BROADCAST_LIMIT),
    db.rpc("family_broadcast_delivery_counts"),
    db.rpc("family_poll_results"),
    db
      .from("documents")
      .select(
        "id, patient_id, category, note, original_name, mime_type, uploaded_at, reviewed_at, patients(full_name), reviewer:profiles!documents_reviewed_by_fkey(full_name)",
      )
      .eq("category", "familia_envio")
      .order("uploaded_at", { ascending: false })
      .limit(RECEIVED_DOCS_LIMIT),
    db
      .from("documents")
      .select(
        "id, patient_id, category, note, original_name, mime_type, uploaded_at, reviewed_at, patients(full_name), uploader:profiles!documents_uploaded_by_fkey(full_name)",
      )
      .eq("shared_with_family", true)
      .neq("category", "familia_envio")
      .order("uploaded_at", { ascending: false })
      .limit(SENT_DOCS_LIMIT),
    supabase
      .from("patients")
      .select("id, full_name, photo_updated_at")
      .not("photo_storage_path", "is", null)
      .order("photo_updated_at", { ascending: false })
      .limit(PHOTOS_LIMIT),
    supabase
      .from("patients")
      .select("id, full_name")
      .neq("status", "arquivado")
      .order("full_name", { ascending: true }),
    loadExternalNpsData(supabase),
  ]);

  const countById = new Map<string, { delivered: number; emailed: number }>(
    ((deliveryCounts ?? []) as { broadcast_id: string; delivered: number; emailed: number }[]).map((c) => [
      c.broadcast_id,
      { delivered: c.delivered, emailed: c.emailed },
    ]),
  );

  const pollVotes = (pollVoteRows ?? []) as PollVote[];
  const votesById = new Map<string, { option_index: number; votes: number }[]>();
  for (const v of pollVotes) {
    const list = votesById.get(v.broadcast_id) ?? [];
    list.push({ option_index: v.option_index, votes: v.votes });
    votesById.set(v.broadcast_id, list);
  }

  let previousParticipation: number | null = null;
  const items: MuralBroadcastItem[] = [];
  const publishedPolls: PublishedPoll[] = [];

  for (const r of (broadcastRows ?? []) as RawBroadcast[]) {
    const c = countById.get(r.id);
    const delivered = c?.delivered ?? 0;
    const emailed = c?.emailed ?? 0;
    const published = isBroadcastPublished(r);

    let poll: MuralBroadcastItem["poll"] = null;
    if (r.poll_options && published) {
      const summary = pollSummary(r.poll_options, votesById.get(r.id) ?? [], delivered);
      poll = {
        rows: summary.rows,
        total: summary.total,
        participationPct: summary.participationPct,
        comparison: participationComparison(summary.participationPct, previousParticipation),
      };
      previousParticipation = summary.participationPct;

      if (r.published_at) {
        publishedPolls.push({
          id: r.id,
          body: r.body,
          published_at: r.published_at,
          poll_options: r.poll_options,
          delivered,
        });
      }
    }

    items.push({ ...r, delivered, emailed, published, poll });
  }

  const calendarItems = items.filter((i) => i.track_position === null);
  const trackItems = items
    .filter((i) => i.track_position !== null)
    .sort((a, b) => (a.track_position ?? 0) - (b.track_position ?? 0));
  const unpublishedPolls = items.filter((i) => i.poll_options !== null && !i.published);
  const pollPanel = buildPollPanel(publishedPolls, pollVotes, now);

  const receivedDocs = sortReceivedFamilyDocuments(
    ((receivedDocRows ?? []) as RawDocumentRow[]).map((d) => ({
      id: d.id,
      patientId: d.patient_id,
      patientName: firstRel(d.patients)?.full_name ?? "Paciente",
      category: d.category,
      note: d.note,
      originalName: d.original_name,
      mimeType: d.mime_type,
      uploadedAt: d.uploaded_at,
      reviewedAt: d.reviewed_at,
      reviewedByName: firstRel(d.reviewer)?.full_name ?? null,
    })),
  );

  const sentDocs: FamilyDocumentItem[] = ((sentDocRows ?? []) as RawDocumentRow[]).map((d) => ({
    id: d.id,
    patientId: d.patient_id,
    patientName: firstRel(d.patients)?.full_name ?? "Paciente",
    category: d.category,
    note: d.note,
    originalName: d.original_name,
    mimeType: d.mime_type,
    uploadedAt: d.uploaded_at,
    reviewedAt: d.reviewed_at,
    reviewedByName: null,
    uploadedByName: firstRel(d.uploader)?.full_name ?? null,
  }));

  const photos: FamilyPhotoItem[] = (photoRows ?? []).map((p) => ({
    patientId: p.id,
    patientName: p.full_name,
    photoUpdatedAt: p.photo_updated_at ?? "",
  }));

  const patients: MuralPatientOption[] = (activePatientRows ?? []).map((p) => ({
    id: p.id,
    fullName: p.full_name,
  }));

  const kpis = computeMuralKpis({
    broadcasts: items,
    receivedDocs,
    sentDocs,
    photosCount: photos.length,
    activePatientsCount: patients.length,
    now,
  });

  return {
    calendarItems,
    trackItems,
    defaultWhen: toBelemInput(nextTuesdayAt10(now)),
    pollPanel,
    unpublishedPolls,
    receivedDocs,
    sentDocs,
    photos,
    patients,
    kpis,
    nps,
  };
}
