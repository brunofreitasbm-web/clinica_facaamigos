import { CLINIC_TIMEZONE } from "@/lib/constants";
import { chartCoords, type GameRecordRow, type GameSeries } from "@/lib/jogos/pure";

const dateFmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: CLINIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const when = (iso: string) => dateFmt.format(new Date(iso)).replace(",", "");

function duration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} min ${s.toString().padStart(2, "0")} s` : `${s} s`;
}

const W = 320;
const H = 90;

/** Linha simples dos pontos do jogo ao longo do tempo (SVG, sem biblioteca). */
function PointsChart({ series }: { series: GameSeries }) {
  const coords = chartCoords(series.points, W, H);
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  const first = series.points[0]!;
  const last = series.points[series.points.length - 1]!;
  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Pontos do jogo ${series.gameName} ao longo do tempo: ${series.points.map((p) => p.score).join(", ")}`}
        className="h-auto w-full max-w-md"
      >
        <line x1="8" y1={H - 8} x2={W - 8} y2={H - 8} stroke="currentColor" strokeOpacity="0.2" />
        {coords.length > 1 && <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />}
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r="3.5" fill="currentColor" />
        ))}
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-ink-faint">
        <span>{when(first.playedAt).split(" ")[0]}</span>
        <span>{when(last.playedAt).split(" ")[0]}</span>
      </figcaption>
    </figure>
  );
}

/** Participações em jogos, somente leitura. Atividade complementar, não é avaliação. */
export function GameActivity({ records, series }: { records: GameRecordRow[]; series: GameSeries[] }) {
  if (records.length === 0) {
    return <p className="text-sm text-ink-faint">Este participante ainda não tem participações em jogos.</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {series.map((s) => (
          <article key={s.gameKey} className="rounded-xl border border-paper-line bg-paper p-5 shadow-2xs">
            <header className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="m-0 text-base font-bold">{s.gameName}</h3>
              <span className="text-xs font-semibold text-ink-faint">
                {s.total} {s.total === 1 ? "participação" : "participações"} · maior: {s.best} pontos do jogo
              </span>
            </header>
            <PointsChart series={s} />
          </article>
        ))}
      </section>

      <section className="rounded-xl border border-paper-line bg-paper p-5 shadow-2xs">
        <h3 className="mb-3 mt-0 text-base font-bold">Participações</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pr-4 font-bold">Data</th>
                <th className="py-2 pr-4 font-bold">Jogo</th>
                <th className="py-2 pr-4 font-bold">Nível</th>
                <th className="py-2 pr-4 font-bold">Pontos do jogo</th>
                <th className="py-2 font-bold">Duração</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} className="border-t border-paper-line">
                  <td className="py-2 pr-4">{when(r.played_at)}</td>
                  <td className="py-2 pr-4">{r.game_name_snapshot}</td>
                  <td className="py-2 pr-4">{r.level == null ? "—" : r.level}</td>
                  <td className="py-2 pr-4 font-semibold">{r.score}</td>
                  <td className="py-2">{duration(r.duration_s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
