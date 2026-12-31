import type { WeekOdds } from "@/lib/odds";
import { pct } from "@/lib/odds-data";
import { list } from "@/lib/teams";
import c from "./odds.module.css";

type Side = { name: string; look: React.CSSProperties };
const CLOSE = 0.75;
const part = (s: Side, p: number) => <div style={{ ...s.look, flex: `${Math.max(0.08, p)} 1 0` }}><b className="big">{pct(p)}</b><span>{s.name}</span></div>;

/** Who's likely to win a matchup that isn't over, and which categories could still go either way. */
export function Chance({ o, away, home, categories, live }: { o: WeekOdds; away: Side; home: Side; categories: string[]; live: boolean }) {
  const cats = categories.map((k) => { const { home: h, away: a } = o.cats[k], t = 1 - h - a, up = h >= a ? home : away; return { k, up, p: Math.max(h, a) + t / 2 }; });
  const open = cats.filter((x) => x.p < CLOSE).sort((a, b) => a.p - b.p);
  return (
    <section className={c.chance}>
      <h2 className="big">{live ? "Chance to win from here" : "Chance to win"}</h2>
      <div className={c.bar}>
        {part(away, o.away)}
        {o.tie >= 0.01 && <i style={{ flex: `${o.tie} 1 0` }} aria-hidden />}
        {part(home, o.home)}
      </div>
      <p>{o.tie >= 0.01 && `${pct(o.tie)} chance of a tie. `}{!live ? "Going by how both teams have done this season. It moves once the games start." : open.length ? `Still up for grabs: ${list(open.map((x) => x.k))}.` : "Every category is leaning one way."}</p>
      {live && (
        <ul className={c.cats}>
          {cats.map(({ k, up, p }) => <li key={k} style={up.look} data-sure={p >= 0.95 || undefined}><b>{k}</b><span>{pct(p)}</span>{p < 0.95 && <i aria-hidden />}<span className="sr-only"> {up.name}</span></li>)}
        </ul>
      )}
    </section>
  );
}
