// Grade do Playground: turnos fechados de 2h, por unidade, com aviso de lotação.
import { PLAYGROUND_BLOCK_CAPACITY } from "./constants.ts";

export type PlaygroundBlock = { start: string; end: string; label: string };

const block = (startHour: number): PlaygroundBlock => {
  const h = (n: number) => String(n).padStart(2, "0");
  return { start: `${h(startHour)}:00`, end: `${h(startHour + 2)}:00`, label: `${startHour}h às ${startHour + 2}h` };
};

const PARQUE_SHOPPING = "11111111-1111-1111-1111-111111111111";
const BOSQUE_GRAO_PARA = "5fc99a57-81ee-4232-a105-1fcb4634cef4";

/** Turnos padrão de 2h (10h-12h, 12h-14h, 14h-16h, 16h-18h). Vale para unidade sem grade própria. */
const DEFAULT_BLOCKS: readonly PlaygroundBlock[] = [block(10), block(12), block(14), block(16)];

/**
 * Grade de cada unidade, conforme o horário do shopping. Para mudar o horário de uma
 * unidade, ajuste só a lista dela aqui.
 */
export const PLAYGROUND_BLOCKS_BY_UNIT: Record<string, readonly PlaygroundBlock[]> = {
  [PARQUE_SHOPPING]: [block(10), block(12), block(14), block(16)],
  [BOSQUE_GRAO_PARA]: [block(10), block(12), block(14), block(16)],
};

/** Turnos da unidade (código do PDV). */
export function blocksForUnit(posUnitId: string): readonly PlaygroundBlock[] {
  return PLAYGROUND_BLOCKS_BY_UNIT[posUnitId] ?? DEFAULT_BLOCKS;
}

/** Cor de cada quadro por unidade (tokens de cor do tema; sem hex fixo). */
export const PLAYGROUND_UNIT_TONE: Record<string, { bg: string; border: string; text: string }> = {
  // Parque Shopping: âmbar.
  "11111111-1111-1111-1111-111111111111": {
    bg: "var(--color-accent-2-100)",
    border: "var(--color-accent-2-500)",
    text: "var(--color-accent-2-700)",
  },
  // Bosque Grão-Pará: verde-água.
  "5fc99a57-81ee-4232-a105-1fcb4634cef4": {
    bg: "var(--color-teal-100)",
    border: "var(--color-teal-hover)",
    text: "var(--color-teal-800)",
  },
};

/** Turno da unidade que contém o horário `HH:mm` (início inclusive, fim exclusive), ou null se cai fora dos turnos dela. */
export function blockForTime(posUnitId: string, time: string): PlaygroundBlock | null {
  return blocksForUnit(posUnitId).find((b) => time >= b.start && time < b.end) ?? null;
}

/** Quantas visitas começam dentro do turno (as canceladas já vêm filtradas). */
export function countInBlock(posUnitId: string, visitStarts: readonly string[], block: PlaygroundBlock): number {
  return visitStarts.filter((t) => blockForTime(posUnitId, t)?.start === block.start).length;
}

/** Aviso, sem travar: passou da lotação do turno. */
export function overCapacity(count: number): boolean {
  return count > PLAYGROUND_BLOCK_CAPACITY;
}

export function capacityMessage(count: number): string | null {
  return overCapacity(count)
    ? `Turno com ${count} crianças. O recomendado é no máximo ${PLAYGROUND_BLOCK_CAPACITY}, mas o agendamento segue.`
    : null;
}
