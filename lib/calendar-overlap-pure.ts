/**
 * Disposição lado a lado de cards que se sobrepõem no tempo (Agenda com várias
 * salas marcadas: dois atendimentos no mesmo horário em salas diferentes).
 * Cada card recebe uma faixa (`lane`) e o total de faixas do seu grupo
 * (`lanes`), para virar left/width em %.
 */
export type OverlapLayout = { lane: number; lanes: number };

export function layoutOverlaps(items: { id: string; start: number; end: number }[]): Map<string, OverlapLayout> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, OverlapLayout>();
  let cluster: { id: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    for (const c of cluster) result.set(c.id, { lane: c.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };

  for (const it of sorted) {
    if (cluster.length > 0 && it.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= it.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.end);
    } else {
      laneEnds[lane] = it.end;
    }
    cluster.push({ id: it.id, lane });
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  flush();
  return result;
}
