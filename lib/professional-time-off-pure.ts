// Bloqueios de agenda por data/período (professional_time_off) viram
// "horário ocupado" do terapeuta, que é o que o gerador de horários do bot e a
// alocação manual de avaliador já respeitam.
import type { BusyRange } from "./evaluation-offer-slots-pure.ts";

export type TimeOffRow = {
  /** null = todos os terapeutas. */
  profile_id: string | null;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// Dia inteiro = até 23:59 (expediente nunca passa disso; evita "24:00" no fuso).
const END_OF_DAY_MIN = 23 * 60 + 59;

export function timeOffToBusy(
  rows: TimeOffRow[],
  days: string[],
  therapistIds: string[],
  toUtcMs: (date: string, minutes: number) => number,
): BusyRange[] {
  const out: BusyRange[] = [];
  for (const r of rows) {
    const targets = r.profile_id ? therapistIds.filter((id) => id === r.profile_id) : therapistIds;
    const startMin = r.start_time ? toMin(r.start_time) : 0;
    const endMin = r.end_time ? toMin(r.end_time) : END_OF_DAY_MIN;
    for (const date of days) {
      if (date < r.start_date || date > r.end_date) continue;
      for (const therapistId of targets) {
        out.push({ therapistId, roomId: null, startMs: toUtcMs(date, startMin), endMs: toUtcMs(date, endMin), date, startMin });
      }
    }
  }
  return out;
}
