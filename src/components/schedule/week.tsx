import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { UpdatedLine } from "@/components/live";
import { glue } from "@/lib/fit";
import type { History, Matchup } from "@/lib/history";
import { loadConfig } from "@/lib/league";
import { hasLineups } from "@/lib/matchday";
import { fmtDateRange, loadCurrentSeason, type Period } from "@/lib/live";
import { Scoreboard } from "./scoreboard";
import c from "./week.module.css";

/** What a week is called: "Week 12", or the playoff round. */
export const weekName = (p: Period, games: Matchup[]) =>
  games.some((m) => m.stage === "final") ? "Championship" : games.some((m) => m.stage === "semifinal") ? "Semifinals" : p.label;

/** One week of the season. */
export async function ScheduleWeek({ week }: { week?: number }) {
  const { h, season, periods, matchups, currentPeriod, sync } = await loadCurrentSeason();
  const players = hasLineups(season.year, await loadConfig());
  const at = Math.max(0, periods.findIndex((p) => p.period === (week ?? currentPeriod))), p = periods[at];
  const of = (n: number) => matchups.filter((m) => m.period === n);
  if (!p) return <div className="wide"><h1 className={`big ${c.empty}`}>The {season.year} schedule isn&apos;t set yet</h1></div>;
  // Games still going come first, then the closest.
  const rank = (m: Matchup) => (m.stage === "final" ? 0 : m.status === "live" ? 1 : 2) * 100 + Math.abs(m.home_w - m.home_l);
  const games = of(p.period).sort((a, b) => rank(a) - rank(b));
  const live = games.some((m) => m.status === "live"), done = games.length > 0 && games.every((m) => m.status === "final");
  const link = (q: Period) => `/schedule/${q.period}`;
  const prev = periods[at - 1], next = periods[at + 1];

  return (
    <div className="wide">
      {live && <AutoRefresh />}
      <div className={c.head}>
        <h1 className="big">{weekName(p, games)}</h1>
        <div>
          <p className={c.dates}>{fmtDateRange(p)}, {season.year}</p>
          {games.length > 1 && p.is_playoffs === false && done && <p>{glue(recap(games, h))}</p>}
          {p.period === currentPeriod && <UpdatedLine status={sync.get("matchups")} live={live} />}
        </div>
      </div>

      <nav aria-label="Weeks">
        <ol className={c.weeks}>
          {periods.map((q) => {
            const g = of(q.period), name = weekName(q, g);
            return (
              <li key={q.period} className={q.is_playoffs ? c.playoffs : ""}>
                <Link href={link(q)} scroll={false} aria-current={q === p ? "page" : undefined} aria-label={g.some((m) => m.status === "live") ? `${name}, live now` : name} className={g.some((m) => m.status === "live") ? c.now : ""}>
                  {q.is_playoffs ? (name === "Championship" ? "Final" : name === "Semifinals" ? "Semis" : name) : q.period}
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      {games.length === 0 ? <p className={c.none}>{p.is_playoffs ? "The playoff matchups aren't set yet." : "No matchups this week."}</p> : (
        <div className={c.games}>{games.map((m) => <Scoreboard key={m.id} m={m} h={h} categories={season.categories} href={players ? `/schedule/${p.period}/${h.franchiseById.get(m.home_id)!.slug}` : undefined} />)}</div>
      )}
      {games.some((m) => m.status !== "upcoming") && <p className={c.key}>Each category is in the color of the team {live ? "winning" : "that won"} it. Lighter grey is a tie.</p>}

      <nav className={c.turn} aria-label="Nearby weeks">
        {prev ? <Link href={link(prev)} className="big">{weekName(prev, of(prev.period))}</Link> : <span />}
        <Link href="/scores">MLB scores</Link>
        <Link href="/history">Past seasons</Link>
        {next ? <Link href={link(next)} className="big">{weekName(next, of(next.period))}</Link> : <span />}
      </nav>
    </div>
  );
}

/** The week in a line: the biggest win and the closest one. */
function recap(games: Matchup[], h: History) {
  const name = (m: Matchup, id: number) => h.teamSeason.get(`${m.year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;
  const gap = (m: Matchup) => Math.abs(m.home_w - m.home_l);
  const say = (m: Matchup, verb: string) => {
    const lost = m.winner_id === m.home_id ? m.away_id : m.home_id;
    return `${name(m, m.winner_id!)} ${verb} ${name(m, lost)} ${Math.max(m.home_w, m.home_l)}-${Math.min(m.home_w, m.home_l)}${m.home_t ? `-${m.home_t}` : ""}.`;
  };
  const won = games.filter((m) => m.winner_id !== null).sort((a, b) => gap(b) - gap(a)), big = won[0], close = won.at(-1);
  if (!big) return "Every matchup ended tied.";
  const swept = Math.max(big.home_w, big.home_l) > 0 && Math.min(big.home_w, big.home_l) === 0 && big.home_t === 0;
  return `${say(big, swept ? "swept" : gap(big) >= 7 ? "crushed" : "beat")}${close && close !== big && gap(close) <= 2 ? ` ${say(close, "edged")}` : ""}`;
}
