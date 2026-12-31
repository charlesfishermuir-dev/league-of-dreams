import Link from "next/link";
import { CLOSE, fmtOf, fmtReal, MAIN, owed, STATS, type Group, type Pitch, type Savant } from "@/lib/savant";
import c from "./player.module.css";

/** Baseball Savant on a player's page: what he should have hit (or allowed), where each skill ranks, and a pitcher's pitches. */
export function SavantPanel({ g, s, id, year, pitches, both }: { g: Group; s: Savant; id: number; year: number; pitches?: Pitch[]; both: boolean }) {
  const hit = g === "hitting", main = MAIN[g], gap = owed(g, s), ranked = Object.keys(s.ranks).length > 2, rows = STATS[g].filter((x) => s.stats[x.key] !== undefined);
  const mix = (pitches ?? []).filter((p) => p.share >= 1);
  if (!rows.length) return null;
  return (
    <section>
      <div className={c.head}>
        <h2 className="big">{both ? (hit ? "How he hits" : "How he pitches") : "Baseball Savant"}</h2>
        {gap !== undefined && <p>{Math.abs(gap) < CLOSE[g] ? `His ${year} ${main} is about what he earned.` : gap > 0 ? `He was better in ${year} than his ${main} says.` : `His ${main} made ${year} look better than it was.`} Savant works out what {hit ? "his contact, strikeouts and walks" : "the contact, strikeouts and walks he allowed"} usually lead to.</p>}
      </div>
      <dl className={c.fair}>
        {Object.keys(s.real).filter((k) => s.fair[k] !== undefined).sort((a, b) => Number(b === main) - Number(a === main)).map((k) => (
          <div key={k}><dt>{k === "AVG" ? (hit ? "Average" : "Average against") : k}</dt><dd><b className="big">{fmtReal(k, s.real[k])}</b><span>Actual</span></dd><dd><b className="big">{fmtReal(k, s.fair[k])}</b><span>Expected</span></dd></div>
        ))}
      </dl>
      <div className={c.list}>
        <p className={c.key}>{ranked ? "The bar shows where he ranks in the majors. 100 is the best." : `He hasn't ${hit ? "batted" : "pitched"} enough in ${year} for Savant to rank all of these, so most have no bar.`}</p>
        <ul>
          {rows.map((x) => {
            const at = s.ranks[x.key];
            return (
              <li key={x.key}>
                <span className={c.name}><strong>{x.label}</strong><small>{x.what}</small></span>
                <span className={c.val}>{fmtOf(x, s.stats[x.key])}{x.unit && <small> {x.unit}</small>}</span>
                <span className={c.bar} data-none={at === undefined || undefined}>{at !== undefined && <><i aria-hidden><i data-low={at < 50 || undefined} style={{ width: `${at}%` }} /></i><b><span className="sr-only">Ranks </span>{at}<span className="sr-only"> out of 100</span></b></>}</span>
              </li>
            );
          })}
        </ul>
      </div>
      {mix.length > 0 && (
        <div className={c.mix}>
          <h3 className="big">His pitches</h3>
          <table>
            <thead><tr><th scope="col">Pitch</th><th scope="col">Used</th><th scope="col">MPH</th><th scope="col">AVG</th><th scope="col">Whiff</th></tr></thead>
            <tbody>{mix.map((p) => <tr key={p.name}><th scope="row">{p.name}<i aria-hidden style={{ width: `${p.share}%` }} /></th><td>{Math.round(p.share)}%</td><td>{p.speed?.toFixed(1) ?? "–"}</td><td>{fmtReal("AVG", p.avg)}</td><td>{p.whiff === undefined ? "–" : `${Math.round(p.whiff)}%`}</td></tr>)}</tbody>
          </table>
          <p>AVG is what batters hit against that pitch. Whiff is how often they swing and miss.</p>
        </div>
      )}
      <p className={c.from}>{year} numbers from <a href={`https://baseballsavant.mlb.com/savant-player/${id}`} target="_blank" rel="noopener noreferrer">his Baseball Savant page</a>. <Link href="/players/savant">Compare players</Link></p>
    </section>
  );
}
