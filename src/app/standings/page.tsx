import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { UpdatedLine } from "@/components/live";
import { fit } from "@/lib/fit";
import { fmtPct, fmtRecord, winPct } from "@/lib/history";
import { loadCurrentSeason, standingsRows, type StandingRow, type WeekResult } from "@/lib/live";
import { paint, teamLook } from "@/lib/teams";
import c from "./standings.module.css";

export const metadata: Metadata = { title: "Standings", description: "Who's in, who's out and who's hot in the League of Dreams." };
export const revalidate = 60;

const PLAYOFF_TEAMS = 4;
const RESULT = { W: "won", L: "lost", T: "tied" };
const FINISH: Record<string, string> = { champion: "Champion", runner_up: "Runner-up", third: "Semifinal", fourth: "Semifinal", semifinal: "Semifinal" };
const games = (n: number) => `${n === 0.5 ? "half a" : Number.isInteger(n) ? n : `${Math.floor(n)}½`} ${n > 1 ? "games" : "game"}`;

export default async function StandingsPage() {
  const { h, season, teams, matchups, periods, sync } = await loadCurrentSeason();
  const rows = standingsRows(teams, matchups);
  const weeksPlayed = new Set(matchups.filter((m) => m.stage === "regular" && m.status === "final").map((m) => m.period)).size;
  const regularWeeks = periods.filter((p) => !p.is_playoffs).length;
  const name = (id: number) => h.teamSeason.get(`${season.year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;
  const champ = teams.find((t) => t.finish === "champion");
  const [first, second] = rows, lastIn = rows[PLAYOFF_TEAMS - 1], firstOut = rows[PLAYOFF_TEAMS];
  if (!first) return <p>The {season.year} standings start after the first week.</p>;
  const gap = lastIn && firstOut ? firstOut.gb - lastIn.gb : 0;
  const lead = second.gb - first.gb;
  const over = weeksPlayed === regularWeeks;

  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">{season.year} standings</h1>
        <div>
          <p className={c.story}>
            {over
              ? <>{first.ts.team_name} finished first by {games(lead)}. {champ && (champ.id === first.ts.id ? "Then they won it all." : `${champ.team_name} won the championship.`)}</>
              : weeksPlayed === 0 ? <>The season hasn&apos;t started yet.</>
              : lead === 0 ? <>{first.ts.team_name} and {second.ts.team_name} are tied for first after {weeksPlayed} of {regularWeeks} weeks.</>
              : <>{first.ts.team_name} in first by {games(lead)} after {weeksPlayed} of {regularWeeks} weeks.</>}
          </p>
          <UpdatedLine status={sync.get("matchups")} />
        </div>
      </div>

      <table className={c.table} role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" className={c.teamHead}>Team</th>
            <th role="columnheader">W-L-T</th>
            <th role="columnheader">Pct</th>
            <th role="columnheader">Back</th>
            <th role="columnheader" className={c.formHead}>Last 5 weeks</th>
            <th role="columnheader" className={c.seasonCol}>Every week</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r, i) => (
            <Row key={r.ts.id} r={r} slug={h.franchiseById.get(r.ts.franchise_id)!.slug} name={name} weeks={regularWeeks}
              cut={i === PLAYOFF_TEAMS ? (over
                ? `${firstOut.ts.team_name} missed by ${gap === 0 ? "a tiebreaker" : games(gap)}`
                : gap === 0 ? `${firstOut.ts.team_name} tied for the last spot` : `${firstOut.ts.team_name} ${games(gap)} out`) : undefined} />
          ))}
        </tbody>
      </table>
      <p className={c.note}>
        Records count every category won, lost and tied, and each category counts as one game in the &ldquo;back&rdquo; column. In the last 5 weeks, W and L are whole weekly matchups, newest on the right.
      </p>
    </div>
  );
}

function Row({ r, slug, name, weeks, cut }: { r: StandingRow; slug: string; name: (id: number) => string; weeks: number; cut?: string }) {
  const look = teamLook(slug), { ts } = r;
  const say = (w: WeekResult) => `Week ${w.period}: ${RESULT[w.result]} ${w.score} against ${name(w.opponentId)}`;
  return (
    <>
      {cut && (
        <tr role="row" className={c.cut}>
          <td role="cell" colSpan={6}><span className="big">Playoff line</span> <span>{cut}</span></td>
        </tr>
      )}
      <tr role="row" className={c.row} style={paint(look)}>
        <th role="rowheader" scope="row" className={c.team}>
          <Link href={`/teams/${slug}`}>
            <span className={`big ${c.place}`}>{ts.place}</span>
            {look.logo && <Image src={look.logo} alt="" width={200} height={200} sizes="100px" />}
            <span className={`fit-box ${c.name}`}>
              <strong className="big fit" style={fit(ts.team_name, true)}>{ts.team_name}</strong>
              <span className={c.who}>{ts.manager_label}{ts.finish && <b className={ts.finish === "champion" ? c.won : ""}>{FINISH[ts.finish]}</b>}</span>
            </span>
          </Link>
        </th>
        <td role="cell" className={c.record}>{fmtRecord(ts.wins, ts.losses, ts.ties)}</td>
        <td role="cell" className={`big ${c.pct}`}>{fmtPct(winPct(ts.wins, ts.losses, ts.ties))}</td>
        <td role="cell" className={c.gb}>{r.gb === 0 ? "First" : <>{r.gb}<span> back</span></>}</td>
        <td role="cell" className={c.form}>
          <ol>{r.weeks.slice(-5).map((w) => <li key={w.period} className={c[w.result]} title={say(w)}><span aria-hidden>{w.result}</span><span className="sr-only">{say(w)}</span></li>)}</ol>
        </td>
        <td role="cell" className={`${c.season} ${c.seasonCol}`}>
          <ol style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }} aria-label={`${r.weeks.filter((w) => w.result === "W").length} weeks won, ${r.weeks.filter((w) => w.result === "L").length} lost`}>
            {r.weeks.map((w) => <li key={w.period} className={c[w.result]} title={say(w)} />)}
          </ol>
        </td>
      </tr>
    </>
  );
}
