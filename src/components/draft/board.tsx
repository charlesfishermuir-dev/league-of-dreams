import Link from "next/link";
import { ROUNDS } from "@/lib/draft";
import { busts, shortLine, steals, type Pick } from "@/lib/draft-picks";
import { fit, glue } from "@/lib/fit";
import { paint } from "@/lib/teams";
import c from "./draft.module.css";

/** Rounds side by side, twelve picks down, each in the color of the team that made it. */
export function Board({ picks, ahead }: { picks: Pick[]; ahead: boolean }) {
  const steal = new Set(steals(picks).slice(0, 5).map((p) => p.pick)), miss = new Set(busts(picks).filter((p) => p.pick <= 36).slice(0, 5).map((p) => p.pick));
  const total = Math.max(ROUNDS, ...picks.map((p) => p.round));
  const rounds = (from: number, to: number) => (
    <div className={c.board} data-ahead={ahead || undefined}>
      {Array.from({ length: to - from }, (_, i) => from + i).map((r) => (
        <section key={r} aria-label={`Round ${r + 1}`}>
          <h3 className="big">Round {r + 1}</h3>
          <ol>
            {picks.filter((p) => p.round === r + 1).map((p) => {
              const tag = steal.has(p.pick) ? "Steal" : miss.has(p.pick) ? "Miss" : null;
              return (
                <li key={p.pick} style={paint(p.look)} data-gone={!p.name && !ahead ? "" : undefined}>
                  <b className="big">{p.pick}</b>
                  <span className="fit-box">
                    <strong className="big fit" style={fit(ahead ? p.team : p.name ?? "No pick made")}>
                      {ahead ? <Link href={`/teams/${p.slug}`}>{p.team}</Link> : p.name ?? "No pick made"}
                    </strong>
                    {!ahead && p.team && <span>{p.team}</span>}
                    {p.from && <span>from {p.from}</span>}
                    {p.out && <span className={c.res}>{p.out.rookie && !p.out.value ? (p.out.line ? `Rookie: ${glue(shortLine(p.out))}` : "No major-league games that season") : glue(shortLine(p.out))}</span>}
                  </span>
                  {tag && <em>{tag}</em>}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
  return (
    <>
      {rounds(0, ROUNDS)}
      {total > ROUNDS && <details className={c.later}><summary>Show rounds {ROUNDS + 1} to {total}</summary>{rounds(ROUNDS, total)}</details>}
    </>
  );
}
