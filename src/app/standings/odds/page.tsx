import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Bars, ByWeek } from "@/components/odds/by-week";
import c from "@/components/odds/odds.module.css";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { loadOdds, pct, type Odds, type OddsRow } from "@/lib/odds-data";
import { initials, paint, teamLook } from "@/lib/teams";

export const metadata: Metadata = { title: "Playoff odds", description: "Every team's chance of making the League of Dreams playoffs and winning it all." };
export const revalidate = 300;

const week = (w: number) => (w ? `after week ${w}` : "before the season");

export default async function OddsPage() {
  const [o, h] = await Promise.all([loadOdds(), loadHistory()]);
  if (!o) return <div className="wide"><div className={c.head}><h1 className="big">Playoff odds</h1><p>They start once the schedule is set.</p></div></div>;
  const finish = (id: number) => h.teamSeason.get(`${o.year}:${id}`)?.finish ?? null, look = (id: number) => teamLook(h.franchiseById.get(id)!.slug, o.year);
  const name = (id: number) => o.rows.find((r) => r.id === id)!.name;
  const left = o.weeks - o.done, even = !o.done && !o.live;

  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">{o.over ? `How the ${o.year} race went` : even ? "Everyone starts even" : lead(o)}</h1>
        {o.over ? turns(o, (id) => !!finish(id)).map((t) => <p key={t}>{t}</p>)
          : <p>{even ? "Four of twelve make the playoffs. The odds start moving when the first games are played." : <>{left ? `${left} ${left === 1 ? "week" : "weeks"} to play. ` : ""}{o.live ? "This week's games count as they stand, and the numbers move with them." : "The numbers move as the games do."}</>}</p>}
      </div>

      <Race o={o}>
      <table className={c.table}>
        <thead><tr><th scope="col">Team</th>{!o.over && <><th scope="col">Playoffs</th><th scope="col" className={c.wide}>First place</th><th scope="col">Title</th></>}{o.done > 0 && <th scope="col" className={c.weeks}>Playoff chance by week. The line is 50%</th>}{o.over && <th scope="col">Finish</th>}</tr></thead>
        <tbody>
          {o.rows.map((r) => {
            const l = look(r.id), move = r.was === null ? 0 : Math.round(r.in * 100) - Math.round(r.was * 100);
            return (
              <tr key={r.id}>
                <th scope="row" style={paint(l)}><Link href={`/teams/${h.franchiseById.get(r.id)!.slug}`}>{l.logo ? <Image src={l.logo} alt="" width={120} height={120} sizes="60px" /> : <i className="big" aria-hidden>{initials(r.name)}</i>}<span className="fit-box"><strong className="big fit" style={fit(r.name)}>{r.name}</strong></span></Link></th>
                {!o.over && <>
                  <td><b className="big">{pct(r.in)}</b><small className={c.tag}>playoffs</small>{move !== 0 && <small>{move > 0 ? "Up" : "Down"} {Math.abs(move)}</small>}</td>
                  <td className={c.wide}>{pct(r.first)}</td>
                  <td>{pct(r.title)}<small className={c.tag}>title</small></td>
                </>}
                {o.done > 0 && <td className={c.weeks}><Bars name={r.name} heights={r.by} labels={r.by.map((x, w) => (o.over && w === o.weeks ? (x > 0.5 ? "100%" : "0%") : pct(x)))} /></td>}
                {o.over && <td className={c.end}>{finish(r.id) === "champion" ? <b className={c.won}>Champion</b> : finish(r.id) ? "Playoffs" : "Missed"}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      </Race>

      {!o.over && !even && o.swings.some((s) => s.matters > 0.03) && (
        <section className={c.sec}>
          <h2 className="big">What this week is worth</h2>
          <p>Each team&apos;s playoff chance if it wins, and if it loses. The biggest games come first.</p>
          <ul className={c.games}>
            {o.swings.filter((s) => s.matters > 0.03).map((s) => (
              <li key={s.id}>
                {([[s.away, s.awayWin, s.awayLose], [s.home, s.homeWin, s.homeLose]] as const).map(([id, win, lose]) => (
                  <div key={id} style={paint(look(id))}><strong>{name(id)}</strong>{win < 0.01 && lose < 0.01 ? <span>Under 1% either way</span> : win > 0.99 && lose > 0.99 ? <span>Over 99% either way</span> : <><span><b>{pct(win)}</b> with a win</span><span><b>{pct(lose)}</b> with a loss</span></>}</div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={c.sec}>
        <h2 className="big">How it works</h2>
        <p>The site plays the rest of the season out 4,000 times. Each team is as good as its own weeks so far say, with the ups and downs of real weeks from past seasons, and counts how often each one gets in.</p>
        <p>Replayed over the seven seasons with weekly results, not counting 2020, teams given about a 50% chance made it 52% of the time, teams given about 90% made it 90%, and teams given about 97% made it 97%. So about one in ten of those 90% teams missed. It doesn&apos;t know about trades or injuries until they show up in the results.</p>
      </section>
    </div>
  );
}

/** The week picker, once there's a week to pick. A finished season opens a week before the end, while it was still a race. */
const Race = ({ o, children }: { o: Odds; children: React.ReactNode }) => (o.done ? <ByWeek last={o.done} start={o.over ? o.done - 1 : o.done}>{children}</ByWeek> : children);

/** The race in a line: who's safe, and how many are fighting for what's left. */
function lead(o: Odds) {
  const safe = o.rows.filter((r) => r.in > 0.95).length, fight = o.rows.filter((r) => r.in <= 0.95 && r.in >= 0.1).length, spots = 4 - safe;
  return !fight || spots <= 0 ? "The field is almost set" : `${COUNT[fight]} teams, ${COUNT[spots].toLowerCase()} ${spots === 1 ? "spot" : "spots"}`;
}
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** The two biggest surprises of a finished season: the longest odds that came in, and the best that didn't. Only from a third of the way through. */
function turns(o: Odds, made: (id: number) => boolean) {
  const from = Math.ceil(o.weeks / 3), at = (r: OddsRow, best: (a: number, b: number) => boolean) => r.by.reduce((k, x, w) => (w >= from && (k < from || best(x, r.by[k])) ? w : k), 0);
  const rose = o.rows.filter((r) => made(r.id)).map((r) => ({ r, w: at(r, (a, b) => a < b) })).sort((a, b) => a.r.by[a.w] - b.r.by[b.w])[0];
  const fell = o.rows.filter((r) => !made(r.id)).map((r) => ({ r, w: at(r, (a, b) => a > b) })).sort((a, b) => b.r.by[b.w] - a.r.by[a.w])[0];
  return [rose && `${rose.r.name} made the playoffs after their chance fell to ${pct(rose.r.by[rose.w])} ${week(rose.w)}.`, fell && `${fell.r.name} missed after reaching ${pct(fell.r.by[fell.w])} ${week(fell.w)}.`].filter((x): x is string => !!x);
}
