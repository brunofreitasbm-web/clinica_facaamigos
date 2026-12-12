import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { nextCalendarDay, todayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { lockOn } from "@/lib/locks-server";
import { getProtocolScale } from "@/lib/protocol-assessments";
import { isUuid } from "@/lib/uuid";
import { assignCatalogKeys, playgroundLevelFilter, resolveActivePlaygroundProtocol } from "./protocol";
import { fetchAll } from "./fetch-all.ts";
import { ageLabel, buildDisplayNames } from "./display.ts";
import { buildSnapshotScores, groupScoresByProtocol, latestItemEntries } from "./snapshot.ts";
import { computeVisitStatus, isConclusionPending, type PlaygroundVisitStatus } from "./status.ts";
import { isSavedAtPlausible, isSavedOnVisitDay } from "./window.ts";
import { isValidGuardianSignatureDataUrl } from "./signature.ts";

type Admin = SupabaseClient<Database>;

type ServiceFail = { ok: false; status: number; code: string; error: string };
type ServiceOk<T> = { ok: true; data: T };
export type ServiceResult<T> = ServiceOk<T> | ServiceFail;

const fail = (status: number, code: string, error: string): ServiceFail => ({ ok: false, status, code, error });
const ok = <T>(data: T): ServiceOk<T> => ({ ok: true, data });

const MAX_ENTRIES_PER_BATCH = 50;
const MAX_EVOLUTION_LENGTH = 4000;

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

type Author = { employeeId: string; name: string; specialty: string | null };

function parseAuthor(raw: unknown): Author | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const employeeId = asString(a.employeeId);
  const name = asString(a.name);
  if (!employeeId || !name || name.length > 120) return null;
  const specialty = asString(a.specialty);
  return { employeeId, name, specialty: specialty ? specialty.slice(0, 60) : null };
}

async function firstEntryAt(admin: Admin, visitId: string): Promise<string | null> {
  const { data } = await admin
    .from("playground_entries")
    .select("saved_at")
    .eq("visit_id", visitId)
    .order("saved_at", { ascending: true })
    .limit(1);
  return data?.[0]?.saved_at ?? null;
}

type VisitRow = Database["public"]["Tables"]["playground_visits"]["Row"];
type SeriesRow = Database["public"]["Tables"]["playground_series"]["Row"];

/** Com a trava do OK desligada, série em rascunho vale como liberada. */
export async function openStatuses(admin: Admin): Promise<string[]> {
  return (await lockOn(admin, "playground_ok_serie")) ? ["liberada"] : ["liberada", "rascunho"];
}

async function loadVisitContext(
  admin: Admin,
  visitId: string,
  posUnitId: string,
): Promise<ServiceResult<{ visit: VisitRow; series: SeriesRow }>> {
  if (!visitId) return fail(400, "bad_request", "Visita não informada.");
  const { data: visit } = await admin.from("playground_visits").select("*").eq("id", visitId).maybeSingle();
  if (!visit) return fail(404, "not_found", "Visita não encontrada.");
  const { data: series } = await admin.from("playground_series").select("*").eq("id", visit.series_id).maybeSingle();
  if (!series) return fail(404, "not_found", "Visita não encontrada.");
  const { data: location } = await admin
    .from("playground_locations")
    .select("pos_unit_id")
    .eq("id", series.location_id)
    .maybeSingle();
  if (!location || (posUnitId && location.pos_unit_id !== posUnitId)) {
    return fail(404, "not_found", "Visita não encontrada.");
  }
  return ok({ visit, series });
}

async function statusFor(admin: Admin, visit: VisitRow, now: Date): Promise<PlaygroundVisitStatus> {
  return computeVisitStatus(
    {
      scheduledStart: visit.scheduled_start,
      durationMin: visit.duration_min,
      arrivedAt: visit.arrived_at,
      leftAt: visit.left_at,
      cancelledAt: visit.cancelled_at,
      firstEntryAt: await firstEntryAt(admin, visit.id),
    },
    now,
    CLINIC_TIMEZONE,
  );
}

// ---------------------------------------------------------------- today

export async function getTodayPayload(admin: Admin, body: Record<string, unknown>, now: Date) {
  const posUnitId = asString(body.posUnitId);
  if (!posUnitId) return fail(400, "bad_request", "Unidade não informada.");

  const empty = {
    serverNow: now.toISOString(),
    protocolConfigured: false,
    scale: null as null | { min: number; max: number; labels: Record<number, string> },
    visits: [] as unknown[],
    catalogs: {} as Record<string, unknown>,
    state: {} as Record<string, unknown>,
    pendingConclusions: [] as unknown[],
  };

  const { data: location } = await admin
    .from("playground_locations")
    .select("id, clinic_id")
    .eq("pos_unit_id", posUnitId)
    .eq("active", true)
    .maybeSingle();
  if (!location) return ok(empty);

  const activeProtocol = await resolveActivePlaygroundProtocol(admin, location.clinic_id);
  if (!activeProtocol) return ok(empty);
  const scale = activeProtocol.scale;

  const { data: seriesList } = await admin
    .from("playground_series")
    .select("*")
    .eq("location_id", location.id)
    .in("status", await openStatuses(admin));
  const series = seriesList ?? [];
  if (series.length === 0) return ok({ ...empty, protocolConfigured: true, scale });
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const seriesIds = series.map((s) => s.id);

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const dayStart = zonedDateTimeToUtc(today, "00:00", CLINIC_TIMEZONE).toISOString();
  const dayEnd = zonedDateTimeToUtc(nextCalendarDay(today), "00:00", CLINIC_TIMEZONE).toISOString();

  const { data: allVisits } = await admin
    .from("playground_visits")
    .select("*")
    .in("series_id", seriesIds)
    .is("cancelled_at", null);
  const visitsAll = allVisits ?? [];
  const todaysVisits = visitsAll
    .filter((v) => v.scheduled_start >= dayStart && v.scheduled_start < dayEnd)
    .sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start));

  const patientIds = [...new Set(series.map((s) => s.patient_id))];
  const { data: patients } = await admin.from("patients").select("id, full_name, birth_date").in("id", patientIds);
  const patientById = new Map((patients ?? []).map((p) => [p.id, p]));

  const entries = await fetchAll((from, to) =>
    admin.from("playground_entries").select("*").in("series_id", seriesIds).order("saved_at").order("id").range(from, to),
  );

  const visitNoById = new Map(visitsAll.map((v) => [v.id, v.visit_no]));

  // O PDV mostra um catálogo por série: o protocolo/nível gravado nas séries antigas;
  // nas novas (sem protocolo), o protocolo ativo inteiro.
  const pairBySeries = new Map(
    series.map((s) => [
      s.id,
      { protocolId: s.protocol_id ?? activeProtocol.id, level: s.protocol_id ? (s.level ?? 0) : 0 },
    ]),
  );
  const todaysPairs = todaysVisits.map((v) => pairBySeries.get(v.series_id)!);
  const catalogKeys = assignCatalogKeys(todaysPairs);
  const levelOf = (seriesId: string) => {
    const pair = pairBySeries.get(seriesId)!;
    return catalogKeys.get(`${pair.protocolId}:${pair.level}`) ?? pair.level;
  };

  const todaysProtocolIds = [...new Set(todaysPairs.map((p) => p.protocolId))];
  const { data: todaysProtocols } = todaysProtocolIds.length
    ? await admin.from("protocols").select("id, name, scale").in("id", todaysProtocolIds)
    : { data: [] };
  const protocolById = new Map((todaysProtocols ?? []).map((p) => [p.id, p]));
  // O PDV aceita uma escala só: a do protocolo do dia, quando for um.
  const dayProtocol = todaysProtocolIds.length === 1 ? protocolById.get(todaysProtocolIds[0]!) : undefined;
  const dayScale = dayProtocol ? getProtocolScale(dayProtocol.scale) : scale;

  const catalogs: Record<string, unknown> = {};
  await Promise.all(
    [...catalogKeys.entries()].map(async ([pairId, key]) => {
      const [protocolId, level] = pairId.split(":") as [string, string];
      const filter = playgroundLevelFilter(protocolById.get(protocolId)?.name ?? activeProtocol.name, Number(level));
      let query = admin
        .from("protocol_items")
        .select("id, domain, item_code, description, sort_order")
        .eq("protocol_id", protocolId)
        .order("sort_order", { ascending: true });
      if (filter.kind === "like") query = query.like("level", filter.value);
      else if (filter.kind === "eq") query = query.eq("level", filter.value);
      const { data: items } = await query;
      const domains: { domain: string; label: string; items: { id: string; code: string; description: string }[] }[] = [];
      for (const item of items ?? []) {
        let group = domains.find((d) => d.domain === item.domain);
        if (!group) {
          group = { domain: item.domain, label: item.domain, items: [] };
          domains.push(group);
        }
        group.items.push({ id: item.id, code: item.item_code, description: item.description });
      }
      catalogs[String(key)] = domains;
    }),
  );

  const displayNames = buildDisplayNames(
    todaysVisits.flatMap((v) => {
      const s = seriesById.get(v.series_id);
      const p = s ? patientById.get(s.patient_id) : undefined;
      return p ? [{ id: v.id, fullName: p.full_name, scheduledStart: v.scheduled_start }] : [];
    }),
  );

  const visits = todaysVisits.map((v) => {
    const s = seriesById.get(v.series_id)!;
    const p = patientById.get(s.patient_id);
    const visitEntries = entries.filter((e) => e.visit_id === v.id);
    const firstEntry = visitEntries[0]?.saved_at ?? null;
    return {
      visitId: v.id,
      seriesId: v.series_id,
      visitNo: v.visit_no,
      totalVisits: s.total_visits,
      scheduledStart: v.scheduled_start,
      durationMin: v.duration_min,
      displayName: displayNames.get(v.id) ?? "Criança",
      ageLabel: p?.birth_date ? ageLabel(p.birth_date, today) : "",
      level: levelOf(s.id),
      status: computeVisitStatus(
        {
          scheduledStart: v.scheduled_start,
          durationMin: v.duration_min,
          arrivedAt: v.arrived_at,
          leftAt: v.left_at,
          cancelledAt: v.cancelled_at,
          firstEntryAt: firstEntry,
        },
        now,
        CLINIC_TIMEZONE,
      ),
      arrivedAt: v.arrived_at,
      leftAt: v.left_at,
      entryCount: visitEntries.length,
      authorCount: new Set(visitEntries.map((e) => e.author_pos_employee_id)).size,
      conclusionPending: false,
    };
  });

  // Estado atual (último valor por item, com autor) e evoluções, por série de hoje.
  const state: Record<string, unknown> = {};
  for (const seriesId of new Set(todaysVisits.map((v) => v.series_id))) {
    const own = entries.filter((e) => e.series_id === seriesId);
    const latest = latestItemEntries(
      own.map((e) => ({
        kind: e.kind as "item" | "evolution",
        protocolItemId: e.protocol_item_id,
        score: e.score,
        savedAt: e.saved_at,
        entry: e,
      })),
    );
    state[seriesId] = {
      items: [...latest.values()]
        .filter((l) => l.score !== null)
        .map((l) => ({
          itemId: l.protocolItemId,
          score: l.score,
          authorName: l.entry.author_name_snapshot,
          authorSpecialty: l.entry.author_specialty_snapshot,
          visitNo: visitNoById.get(l.entry.visit_id) ?? null,
          savedAt: l.entry.saved_at,
        })),
      evolutions: own
        .filter((e) => e.kind === "evolution")
        .map((e) => ({ visitId: e.visit_id, text: e.text, authorName: e.author_name_snapshot, savedAt: e.saved_at })),
    };
  }

  // Séries com a última visita agendada já passada e sem conclusão.
  const pendingConclusions = series
    .filter((s) =>
      isConclusionPending(
        {
          status: s.status as "liberada",
          activeVisitStarts: visitsAll.filter((v) => v.series_id === s.id).map((v) => v.scheduled_start),
        },
        now,
        CLINIC_TIMEZONE,
      ),
    )
    .map((s) => {
      const p = patientById.get(s.patient_id);
      const names = buildDisplayNames(p ? [{ id: s.id, fullName: p.full_name, scheduledStart: "" }] : []);
      const lastStart = visitsAll
        .filter((v) => v.series_id === s.id)
        .map((v) => v.scheduled_start)
        .sort()
        .at(-1);
      return {
        seriesId: s.id,
        displayName: names.get(s.id) ?? "Criança",
        ageLabel: p?.birth_date ? ageLabel(p.birth_date, today) : "",
        lastVisitStart: lastStart ?? null,
      };
    });

  return ok({
    serverNow: now.toISOString(),
    protocolConfigured: true,
    scale: dayScale,
    visits,
    catalogs,
    state,
    pendingConclusions,
  });
}

// ---------------------------------------------------------------- visit

export async function recordVisitAction(admin: Admin, body: Record<string, unknown>, now: Date) {
  const action = asString(body.action);
  if (action !== "arrive" && action !== "leave") return fail(400, "bad_request", "Ação inválida.");
  const employeeId = asString(body.employeeId);
  if (!employeeId) return fail(400, "bad_request", "Colaborador não informado.");
  const at = asString(body.at);
  if (!at || !isSavedAtPlausible(at, now)) return fail(400, "bad_request", "Horário inválido.");

  const ctx = await loadVisitContext(admin, asString(body.visitId), asString(body.posUnitId));
  if (!ctx.ok) return ctx;
  const { visit, series } = ctx.data;
  if (!(await openStatuses(admin)).includes(series.status) || visit.cancelled_at) {
    return fail(409, "series_closed", "Esta visita não está mais disponível.");
  }
  if (!isSavedOnVisitDay(at, visit.scheduled_start, CLINIC_TIMEZONE)) {
    return fail(409, "day_closed", "O dia desta visita já terminou.");
  }

  if (action === "arrive") {
    let guardianSignatureDataUrl: string | null = null;
    if (body.guardianSignatureDataUrl !== undefined && body.guardianSignatureDataUrl !== null && body.guardianSignatureDataUrl !== "") {
      if (!isValidGuardianSignatureDataUrl(body.guardianSignatureDataUrl)) {
        return fail(400, "bad_request", "Assinatura do responsável inválida.");
      }
      guardianSignatureDataUrl = body.guardianSignatureDataUrl;
    }
    await admin
      .from("playground_visits")
      .update({
        arrived_at: at,
        arrived_by_pos_employee_id: employeeId,
        ...(guardianSignatureDataUrl
          ? { guardian_signature_data_url: guardianSignatureDataUrl, guardian_signed_at: at }
          : {}),
      })
      .eq("id", visit.id)
      .is("arrived_at", null);
  } else {
    // Saída sem chegada registrada: carimba a chegada junto, para não travar o fluxo.
    if (!visit.arrived_at) {
      await admin
        .from("playground_visits")
        .update({ arrived_at: at, arrived_by_pos_employee_id: employeeId })
        .eq("id", visit.id)
        .is("arrived_at", null);
    }
    await admin
      .from("playground_visits")
      .update({ left_at: at, left_by_pos_employee_id: employeeId })
      .eq("id", visit.id)
      .is("left_at", null);
  }

  const { data: fresh } = await admin.from("playground_visits").select("*").eq("id", visit.id).single();
  const current = fresh ?? visit;
  return ok({
    status: await statusFor(admin, current, now),
    arrivedAt: current.arrived_at,
    leftAt: current.left_at,
  });
}

// ---------------------------------------------------------------- entries

type EntryInput = {
  idempotencyKey: string;
  kind: "item" | "evolution";
  itemId: string | null;
  score: number | null;
  text: string | null;
  savedAt: string;
};

export async function recordEntries(
  admin: Admin,
  body: Record<string, unknown>,
  now: Date,
  opts: { allowProtocol?: (name: string) => boolean } = {},
) {
  const author = parseAuthor(body.author);
  if (!author) return fail(400, "bad_request", "Autor inválido.");
  const rawEntries = Array.isArray(body.entries) ? body.entries : null;
  if (!rawEntries || rawEntries.length === 0) return fail(400, "bad_request", "Nada para salvar.");
  if (rawEntries.length > MAX_ENTRIES_PER_BATCH) return fail(400, "bad_request", "Lote grande demais.");

  const ctx = await loadVisitContext(admin, asString(body.visitId), asString(body.posUnitId));
  if (!ctx.ok) return ctx;
  const { visit, series } = ctx.data;
  if (!(await openStatuses(admin)).includes(series.status) || visit.cancelled_at) {
    return fail(409, "series_closed", "Esta avaliação já foi concluída.");
  }
  if (!visit.arrived_at) return fail(409, "not_arrived", "Marque a chegada da criança antes de avaliar.");

  // Vale item de protocolo ativo da clínica (ou o da própria série antiga), com a escala dele.
  // Sem `allowProtocol` (ponte do PDV, sem login) só os dois que o PDV mostra: ESDM exige certificação.
  const allowProtocol = opts.allowProtocol ?? ((name: string) => name === "vbmapp" || name === "meus_progressos");
  const itemIds = [...new Set(rawEntries.map((e) => (e as Record<string, unknown> | null)?.itemId).filter(isUuid))];
  const { data: itemRows, error: itemsError } = itemIds.length
    ? await admin.from("protocol_items").select("id, protocol_id, protocols!inner(name, scale, active, clinic_id)").in("id", itemIds)
    : { data: [], error: null };
  if (itemsError) return fail(500, "server_error", "Não foi possível salvar agora.");
  const scaleByItem = new Map<string, ReturnType<typeof getProtocolScale>>();
  for (const row of itemRows ?? []) {
    const protocol = Array.isArray(row.protocols) ? row.protocols[0] : row.protocols;
    if (!protocol || protocol.clinic_id !== series.clinic_id) continue;
    if (!protocol.active && row.protocol_id !== series.protocol_id) continue;
    if (!allowProtocol(protocol.name)) continue;
    scaleByItem.set(row.id, getProtocolScale(protocol.scale));
  }

  const rejected: { idempotencyKey: string; code: string; error: string }[] = [];
  const valid: EntryInput[] = [];

  for (const raw of rawEntries) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const key = asString(e.idempotencyKey);
    const reject = (code: string, error: string) => rejected.push({ idempotencyKey: key, code, error });
    if (!key || key.length > 200) {
      reject("bad_request", "Entrada sem identificador.");
      continue;
    }
    const savedAt = asString(e.savedAt);
    if (!savedAt || !isSavedAtPlausible(savedAt, now)) {
      reject("bad_request", "Horário inválido.");
      continue;
    }
    if (!isSavedOnVisitDay(savedAt, visit.scheduled_start, CLINIC_TIMEZONE)) {
      reject("day_closed", "O dia desta visita já terminou.");
      continue;
    }
    if (e.kind === "item") {
      const itemId = asString(e.itemId);
      const scale = scaleByItem.get(itemId);
      if (!scale) {
        reject("bad_request", "Item de um protocolo que não está disponível.");
        continue;
      }
      let score: number | null = null;
      if (e.score !== null && e.score !== undefined) {
        const n = Number(e.score);
        if (!Number.isInteger(n) || n < scale.min || n > scale.max) {
          reject("bad_request", "Pontuação inválida.");
          continue;
        }
        score = n;
      }
      valid.push({ idempotencyKey: key, kind: "item", itemId, score, text: null, savedAt });
    } else if (e.kind === "evolution") {
      const text = asString(e.text);
      if (!text || text.length > MAX_EVOLUTION_LENGTH) {
        reject("bad_request", "Texto de evolução inválido.");
        continue;
      }
      valid.push({ idempotencyKey: key, kind: "evolution", itemId: null, score: null, text, savedAt });
    } else {
      reject("bad_request", "Tipo de entrada inválido.");
    }
  }

  let duplicates = 0;
  let accepted = 0;
  if (valid.length > 0) {
    const { data: existing } = await admin
      .from("playground_entries")
      .select("idempotency_key")
      .in("idempotency_key", valid.map((v) => v.idempotencyKey));
    const existingKeys = new Set((existing ?? []).map((e) => e.idempotency_key));
    duplicates = valid.filter((v) => existingKeys.has(v.idempotencyKey)).length;
    const fresh = valid.filter((v) => !existingKeys.has(v.idempotencyKey));

    if (fresh.length > 0) {
      const rows = fresh.map((v) => ({
        series_id: series.id,
        visit_id: visit.id,
        kind: v.kind,
        protocol_item_id: v.itemId,
        score: v.score,
        text: v.text,
        author_pos_employee_id: author.employeeId,
        author_name_snapshot: author.name,
        author_specialty_snapshot: author.specialty,
        device_id: asString(body.deviceId) || null,
        saved_at: v.savedAt,
        idempotency_key: v.idempotencyKey,
      }));
      const { error } = await admin.from("playground_entries").insert(rows);
      if (error) {
        if (error.code === "23505") {
          // Corrida com um reenvio da fila: grava uma a uma e conta as repetidas.
          for (const row of rows) {
            const { error: oneError } = await admin.from("playground_entries").insert(row);
            if (!oneError) accepted += 1;
            else if (oneError.code === "23505") duplicates += 1;
            else {
              console.error("[playground] falha ao gravar entrada:", oneError);
              return fail(500, "server_error", "Não foi possível salvar agora.");
            }
          }
        } else {
          console.error("[playground] falha ao gravar entradas:", error);
          return fail(500, "server_error", "Não foi possível salvar agora.");
        }
      } else {
        accepted = rows.length;
      }
    }
  }

  return ok({ accepted, duplicates, rejected });
}

// ---------------------------------------------------------------- conclude

export async function concludeSeries(
  admin: Admin,
  body: Record<string, unknown>,
  now: Date,
  opts: { assessedBy?: string } = {},
) {
  const author = parseAuthor(body.author);
  if (!author) return fail(400, "bad_request", "Autor inválido.");
  const savedAt = asString(body.savedAt);
  if (!savedAt || !isSavedAtPlausible(savedAt, now)) return fail(400, "bad_request", "Horário inválido.");

  const ctx = await loadVisitContext(admin, asString(body.visitId), asString(body.posUnitId));
  if (!ctx.ok) return ctx;
  const { visit, series } = ctx.data;

  if (series.status === "concluida") return ok({ seriesStatus: "concluida" as const });
  if (!(await openStatuses(admin)).includes(series.status) || visit.cancelled_at) {
    return fail(409, "series_closed", "Esta avaliação não pode ser concluída.");
  }
  if (!isSavedOnVisitDay(savedAt, visit.scheduled_start, CLINIC_TIMEZONE)) {
    return fail(409, "day_closed", "O dia desta visita já terminou.");
  }

  const entries = await fetchAll((from, to) =>
    admin
      .from("playground_entries")
      .select("kind, protocol_item_id, score, saved_at")
      .eq("series_id", series.id)
      .order("saved_at")
      .order("id")
      .range(from, to),
  );
  const scores = buildSnapshotScores(
    entries.map((e) => ({
      kind: e.kind as "item" | "evolution",
      protocolItemId: e.protocol_item_id,
      score: e.score,
      savedAt: e.saved_at,
    })),
  );
  const scoredIds = Object.keys(scores);
  if (scoredIds.length === 0) {
    return fail(409, "empty", "Preencha ao menos um item antes de concluir a avaliação.");
  }

  const protocolByItem = new Map<string, string>();
  // Em blocos para a URL da consulta não estourar.
  for (let i = 0; i < scoredIds.length; i += 200) {
    const { data, error } = await admin.from("protocol_items").select("id, protocol_id").in("id", scoredIds.slice(i, i + 200));
    if (error) return fail(500, "server_error", "Não foi possível concluir agora.");
    for (const item of data ?? []) protocolByItem.set(item.id, item.protocol_id);
  }

  // ignoreDuplicates: conclusão repetida (outro tablet ou reenvio) reaproveita o que já existe.
  const { error: insertError } = await admin.from("protocol_assessments").upsert(
    [...groupScoresByProtocol(scores, protocolByItem)].map(([protocolId, protocolScores]) => ({
      patient_id: series.patient_id,
      protocol_id: protocolId,
      assessed_by: opts.assessedBy ?? null,
      source: "playground",
      playground_series_id: series.id,
      scores: protocolScores,
      assessed_at: savedAt,
    })),
    { onConflict: "playground_series_id,protocol_id", ignoreDuplicates: true },
  );
  if (insertError) {
    console.error("[playground] falha ao gerar o registro oficial:", insertError);
    return fail(500, "server_error", "Não foi possível concluir agora.");
  }
  const { data: created } = await admin
    .from("protocol_assessments")
    .select("id")
    .eq("playground_series_id", series.id)
    .order("protocol_id")
    .limit(1);
  const assessmentId = created?.[0]?.id;
  if (!assessmentId) return fail(500, "server_error", "Não foi possível concluir agora.");

  await admin
    .from("playground_series")
    .update({
      status: "concluida",
      concluded_at: savedAt,
      concluded_by_name: author.name,
      protocol_assessment_id: assessmentId,
    })
    .eq("id", series.id)
    .in("status", await openStatuses(admin));

  // Visitas futuras (ainda sem chegada) deixam de valer.
  await admin
    .from("playground_visits")
    .update({ cancelled_at: now.toISOString() })
    .eq("series_id", series.id)
    .is("cancelled_at", null)
    .is("arrived_at", null)
    .neq("id", visit.id);

  return ok({ seriesStatus: "concluida" as const });
}
