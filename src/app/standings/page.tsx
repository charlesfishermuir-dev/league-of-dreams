import type { Metadata } from "next";
import Link from "next/link";
import { UpdatedLine } from "@/components/live";
import { PLAYOFF_TEAMS, StandingsTable } from "@/components/standings-table";
import { today } from "@/lib/league";
import { loadCurrentSeason, standingsRows, type Period } from "@/lib/live";
import c from "@/components/standings-table.module.css";

export const metadata: Metadata = { title: "Standings", description: "Who's in, who's out and who's hot in the League of Dreams." };
export const revalidate = 60;

const games = (n: number) => `${n === 0.5 ? "half a" : Number.isInteger(n) ? n : `${Math.floor(n)}½`} ${n > 1 ? "games" : "game"}`;

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** What to say while nobody has a record yet. */
const before = (w: Period | undefined, now: string) => (!w?.start_date || !w.end_date ? "The season hasn't started yet."
  : now < w.start_date ? `The season starts ${day(w.start_date)}.` : `${w.label} is on. The first results count when it ends ${day(w.end_date)}.`);

export default async function StandingsPage() {
  const { h, season, teams, matchups, periods, sync } = await loadCurrentSeason();
  const rows = standingsRows(teams, matchups);
  const weeksPlayed = new Set(matchups.filter((m) => m.stage === "regular" && m.status === "final").map((m) => m.period)).size;
  const regularWeeks = periods.filter((p) => !p.is_playoffs).length;
  const champ = teams.find((t) => t.finish === "champion");
  const [first, second] = rows, lastIn = rows[PLAYOFF_TEAMS - 1], firstOut = rows[PLAYOFF_TEAMS];
  if (!first) return <p>The {season.year} standings start after the first week.</p>;
  const gap = lastIn && firstOut ? firstOut.gb - lastIn.gb : 0;
  const lead = second.gb - first.gb;
  const over = weeksPlayed === regularWeeks;

  const cut = !firstOut ? "" : over
    ? `${firstOut.ts.team_name} missed by ${gap === 0 ? "a tiebreaker" : games(gap)}`
    : gap === 0 ? `${firstOut.ts.team_name} tied for the last spot` : `${firstOut.ts.team_name} ${games(gap)} out`;

  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">{season.year} standings</h1>
        <div>
          <p className={c.story}>
            {over
              ? <>{first.ts.team_name} finished first by {games(lead)}. {champ && (champ.id === first.ts.id ? "Then they won it all." : `${champ.team_name} won the championship.`)}</>
              : weeksPlayed === 0 ? <>{before(periods[0], today())}</>
              : lead === 0 ? <>{first.ts.team_name} and {second.ts.team_name} are tied for first after {weeksPlayed} of {regularWeeks} weeks.</>
              : <>{first.ts.team_name} in first by {games(lead)} after {weeksPlayed} of {regularWeeks} weeks.</>}
          </p>
          <p className={c.odds}><Link href="/standings/odds">{over ? "How the race went" : "Playoff odds"}</Link></p>
          <UpdatedLine status={sync.get("matchups")} />
        </div>
      </div>

      <StandingsTable rows={rows} h={h} weeks={regularWeeks} cut={cut} matchups={matchups} categories={season.categories} />
      <p className={c.note}>
        Records count every category won, lost and tied, and each category counts as one game in the &ldquo;back&rdquo; column. In the last 5 weeks, W and L are whole weekly matchups, newest on the right. Pick any week to see that matchup.
      </p>
    </div>
  );
}
