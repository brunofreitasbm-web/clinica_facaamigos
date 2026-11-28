import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NON_OCCURRED_STATUSES,
  NON_OCCURRED_IN_FILTER,
} from "../lib/appointment-visibility.ts";
import {
  BOOKED_APPOINTMENT_STATUSES,
  isBookedAppointmentStatus,
  OPEN_OFFER_STATUSES,
  OFFER_AWAITING_FAMILY_STATUSES,
} from "../lib/status-sets.ts";

const asSet = (a: readonly string[]) => [...new Set(a)].sort().join("|");

// Oráculos: literais copiados das cópias originais antes da troca.
const ORIGINAL_GRID_EXCLUDED = ["cancelada_familia", "cancelada_terapeuta", "cancelada_clinica", "remarcada"];
const ORIGINAL_WAVE_CANCELLED = ["cancelada_familia", "cancelada_terapeuta", "cancelada_clinica", "remarcada"];
const ORIGINAL_FILTER_LITERAL = "(cancelada_familia,cancelada_terapeuta,cancelada_clinica,remarcada)";

test("não ocorridas: conjunto e string de filtro idênticos às cópias originais", () => {
  assert.equal(asSet(NON_OCCURRED_STATUSES), asSet(ORIGINAL_GRID_EXCLUDED));
  assert.equal(asSet(NON_OCCURRED_STATUSES), asSet(ORIGINAL_WAVE_CANCELLED));
  assert.equal(NON_OCCURRED_IN_FILTER, ORIGINAL_FILTER_LITERAL);
  assert.equal(`(${ORIGINAL_WAVE_CANCELLED.join(",")})`, NON_OCCURRED_IN_FILTER);
  assert.equal(`(${[...NON_OCCURRED_STATUSES].join(",")})`, NON_OCCURRED_IN_FILTER);
});

test("includes de GRID_EXCLUDED original == da fonte única numa grade ampla", () => {
  const grid = ["", " ", "agendada", "confirmada", "realizada", "falta_familia", "falta_terapeuta", "em_atendimento",
    "remarcada", "Remarcada", "cancelada", "cancelada_familia", "cancelada_terapeuta", "cancelada_clinica",
    "cancelada_clinica ", "aguardando_aprovacao_supervisao", "remarcado", "é"];
  for (const s of grid) {
    assert.equal(ORIGINAL_GRID_EXCLUDED.includes(s), (NON_OCCURRED_STATUSES as readonly string[]).includes(s), s);
  }
});

test("agendada||confirmada: helper == expressão original", () => {
  const orig = (s: string | null | undefined) => s === "agendada" || s === "confirmada";
  const grid = [null, undefined, "", "agendada", "confirmada", "Agendada", "realizada", "agendada ", "falta_familia", "remarcada"];
  for (const s of grid) {
    assert.equal(isBookedAppointmentStatus(s as string), orig(s), String(s));
  }
  assert.deepEqual([...BOOKED_APPOINTMENT_STATUSES], ["agendada", "confirmada"]);
});

test("status vivos de evaluation_offers: mesma ordem e valores dos literais originais", () => {
  assert.deepEqual([...OPEN_OFFER_STATUSES], ["aguardando_interesse", "aguardando_escolha", "aguardando_supervisor"]);
  assert.deepEqual([...OFFER_AWAITING_FAMILY_STATUSES], ["aguardando_interesse", "aguardando_escolha"]);
  const orig3 = ["aguardando_interesse", "aguardando_escolha", "aguardando_supervisor"];
  for (const s of [null, undefined, "", "falhou", "cancelado", "expirado", "sem_horario", ...orig3]) {
    assert.equal(orig3.includes(s as string), (OPEN_OFFER_STATUSES as readonly string[]).includes(s as string), String(s));
  }
});
