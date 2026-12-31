import Image from "next/image";
import Link from "next/link";
import { fit } from "@/lib/fit";
import { fmtPct, fmtRecord, hasPlayed, winPct, type History, type Matchup } from "@/lib/history";
import type { StandingRow, WeekResult } from "@/lib/live";
import { peekData } from "@/lib/peek";
import { initials, paint, teamLook } from "@/lib/teams";
import { MatchupPeek, WeekMark } from "./matchup-peek";
import c from "./standings-table.module.css";

export const PLAYOFF_TEAMS = 4;
const RESULT = { W: "won", L: "lost", T: "tied" };
const FINISH: Record<string, string> = { champion: "Champion", runner_up: "Runner-up", third: "Semifinal", fourth: "Semifinal", semifinal: "Semifinal" };

/** Standings in team colors. Seasons with weekly results also get recent form and the week-by-week strip. */
export function StandingsTable({ rows, h, weeks, cut, matchups, categories }: { rows: StandingRow[]; h: History; weeks: number; cut: string; matchups: Matchup[]; categories: string[] }) {
  const form = rows.some((r) => r.weeks.length > 0);
  const year = rows[0]?.ts.year, started = rows.some((r) => hasPlayed(r.ts));
  const name = (id: number) => h.teamSeason.get(`${year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;
  const table = (
      <table className={`${c.table} ${form ? "" : c.plain}`} role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" className={c.teamHead}>Team</th>
            <th role="columnheader">W-L-T</th>
            <th role="columnheader">Pct</th>
            <th role="columnheader">Back</th>
            {form && <><th role="columnheader" className={c.formHead}>Last 5 weeks</th><th role="columnheader" className={c.seasonCol}>Every week</th></>}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r, i) => (
            <Row key={r.ts.id} r={r} slug={h.franchiseById.get(r.ts.franchise_id)!.slug} name={name} weeks={weeks}
              cut={started && i === PLAYOFF_TEAMS ? cut : undefined} form={form} started={started} />
          ))}
        </tbody>
      </table>
  );
  return form ? <MatchupPeek {...peekData(h, year, matchups, categories)}>{table}</MatchupPeek> : table;
}

function Row({ r, slug, name, weeks, cut, form, started }: { r: StandingRow; slug: string; name: (id: number) => string; weeks: number; cut?: string; form: boolean; started: boolean }) {
  const look = teamLook(slug, r.ts.year), { ts } = r;
  const say = (w: WeekResult) => `Week ${w.period}: ${RESULT[w.result]} ${w.score} against ${name(w.opponentId)}`;
  return (
    <>
      {cut !== undefined && (
        <tr role="row" className={c.cut}>
          <td role="cell" colSpan={form ? 6 : 4}><span className="big">Playoff line</span> <span>{cut}</span></td>
        </tr>
      )}
      <tr role="row" className={c.row} style={paint(look)}>
        <th role="rowheader" scope="row" className={c.team}>
          <Link href={`/teams/${slug}`}>
            <span className={`big ${c.place}`}>{started ? ts.place : "–"}</span>
            {look.logo ? <Image src={look.logo} alt="" width={200} height={200} sizes="100px" /> : <i className={`big ${c.initials}`} aria-hidden>{initials(ts.team_name)}</i>}
            <span className={`fit-box ${c.name}`}>
              <strong className="big fit" style={fit(ts.team_name, true)}>{ts.team_name}</strong>
              <span className={c.who}>{ts.manager_label}{ts.finish && <b className={ts.finish === "champion" ? c.won : ""}>{FINISH[ts.finish]}</b>}</span>
            </span>
          </Link>
        </th>
        <td role="cell" className={c.record}>{fmtRecord(ts.wins, ts.losses, ts.ties)}</td>
        <td role="cell" className={`big ${c.pct}`}>{started ? fmtPct(winPct(ts.wins, ts.losses, ts.ties)) : "–"}</td>
        <td role="cell" className={c.gb}>{!started ? "–" : r.gb === 0 ? "First" : <>{r.gb}<span> back</span></>}</td>
        {form && <>
        <td role="cell" className={c.form}>
          <ol>{r.weeks.slice(-5).map((w) => <li key={w.id}><WeekMark id={w.id} team={ts.franchise_id} className={c[w.result]} label={say(w)}>{w.result}</WeekMark></li>)}</ol>
        </td>
        <td role="cell" className={`${c.season} ${c.seasonCol}`}>
          <ol style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }} aria-label={`${r.weeks.filter((w) => w.result === "W").length} weeks won, ${r.weeks.filter((w) => w.result === "L").length} lost`}>
            {r.weeks.map((w) => <li key={w.id}><WeekMark id={w.id} team={ts.franchise_id} className={c[w.result]} label={say(w)} /></li>)}
          </ol>
        </td>
        </>}
      </tr>
    </>
  );
}
