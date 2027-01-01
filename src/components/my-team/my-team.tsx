import Link from "next/link";
import { AutoRefresh } from "@/components/refresh";
import { Scoreboard } from "@/components/schedule/scoreboard";
import { loadHistory, type Matchup } from "@/lib/history";
import { addDays, CATS, fmtDate, fmtTime, loadConfig, must } from "@/lib/league";
import { loadSlate, type SlateGame } from "@/lib/mlb";
import { loadOwnFresh, type Period } from "@/lib/live";
import { UpdatedLine } from "@/components/updated-line";
import { loadChance, pct } from "@/lib/odds-data";
import { loadMyDay } from "@/lib/my-team";
import { paint, teamLook } from "@/lib/teams";
import { resting } from "@/lib/lineup";
import { HasTv, Watch } from "@/components/watch/watch";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Lineup } from "./lineup";
import c from "./my-team.module.css";

type Move = (day: string, slots: Record<string, string>) => Promise<{ error?: string }>;
type Send = (f: FormData) => Promise<void>;
type Props = {
  db: Pick<SupabaseClient, "from" | "rpc">; team: number; name: string; slug: string; day: string; today: string; now: number;
  said: { done?: string; error?: string }; move: Move; drop: Send; rename: Send; slate?: (day: string) => Promise<Map<number, SlateGame>>;
};

/** A manager's lineup page. Who's asking and what they're allowed to do is settled before this, and checked again by the database. */
export async function MyTeam({ db, team, name, slug, day, today, now, said, move, drop, rename, slate = loadSlate }: Props) {
  const config = await loadConfig(db);
  if (!config) return <p className={c.pad}>The league isn&apos;t set up yet.</p>;
  const [d, h, log, weeks] = await Promise.all([
    slate(day).catch(() => null).then((s) => loadMyDay(db, team, day, now, today, s)), loadHistory(),
    must<{ id: number; at: string; action: string; detail: Record<string, unknown> }[]>(db.from("league_log").select("*").order("id", { ascending: false }).limit(20)),
    must<Period[]>(db.from("own_periods").select("*").eq("year", config.year).lte("start_date", day).gte("end_date", day)),
  ]);
  const matchup = weeks[0] && (await must<Matchup[]>(db.from("own_matchups").select("*").eq("year", config.year).eq("period", weeks[0].period).or(`home_id.eq.${team},away_id.eq.${team}`)))[0];
  const rival = matchup && h.franchiseById.get(matchup.home_id === team ? matchup.away_id : matchup.home_id)?.name;
  const [us, them] = matchup?.home_id === team ? [matchup.home_w, matchup.home_l] : [matchup?.home_l ?? 0, matchup?.home_w ?? 0];
  const count = `${Math.max(us, them)}-${Math.min(us, them)}${matchup?.home_t ? `-${matchup.home_t}` : ""}`;
  const score = !matchup ? null : matchup.status === "upcoming" ? `This week you play ${rival}.` : `This week you${matchup.status === "final" ? (us === them ? " tied" : us > them ? " beat" : " lost to") : us === them ? "'re level with" : us > them ? "'re ahead of" : "'re behind"} ${rival}, ${count}.`;
  const fresh = matchup?.status === "live" ? await loadOwnFresh().catch(() => null) : null;
  const odds = matchup && day === today ? await loadChance(db, h, matchup, weeks[0], CATS).catch(() => null) : null;
  const soon = day >= today && day <= addDays(today, 14);
  const label = day === today ? "today" : fmtDate(day, { weekday: "long" });
  // Before Opening Day the next game is weeks away, which is the thing to know.
  const quiet = d.games ? null : d.next && d.next > addDays(day, 7) ? `First games ${fmtDate(d.next, { month: "long", day: "numeric" })}` : `No games ${label}`;

  return (
    <div className="wide">
      {day === today && d.live && <AutoRefresh seconds={60} />}
      {day === today && d.games > 0 && <Watch follow men={d.rows.filter((r) => r.slot !== "IL").map((r) => ({ id: r.id, name: r.name, note: resting(r.slot) ? "On your bench" : "", starts: !resting(r.slot) }))} />}
      <Lineup key={day} day={day} label={label} past={day < today} quiet={quiet} rows={d.rows} places={d.places} look={paint(teamLook(slug))}
        editable={config.lineups_open && soon} closed={!config.lineups_open} canDrop={config.claims_open && day >= today}
        statYear={d.statYear} formEnd={d.formEnd && fmtDate(d.formEnd, { month: "long", day: "numeric" })} said={said} move={move} drop={drop} score={score && odds ? `${score} You have a ${pct(matchup.home_id === team ? odds.home : odds.away)} chance to win it.` : score}>
        <nav className={c.days} aria-label="Day">
          {day > addDays(today, 7) || day < today ? <Link href="/my-team" scroll={false} prefetch={false}><b>Today</b><span>Go back</span></Link> : <Link href={`/my-team?day=${addDays(today, -1)}`} scroll={false} prefetch={false}><b>{fmtDate(addDays(today, -1), { weekday: "short" })}</b><span>Yesterday</span></Link>}
          {d.days.map((x) => (
            <Link key={x.day} href={x.day === today ? "/my-team" : `/my-team?day=${x.day}`} scroll={false} prefetch={false} aria-current={x.day === day ? "date" : undefined}>
              <b>{x.day === today ? "Today" : `${fmtDate(x.day, { weekday: "short" })} ${Number(x.day.slice(8))}`}</b><span>{x.count ? `${x.count} play` : "No games"}</span>
            </Link>
          ))}
        </nav>
      </Lineup>

      {matchup && <section className={c.week} id="week"><h2 className={`big ${c.h2}`}>This week</h2>{fresh && <div className={c.fresh}><UpdatedLine fresh={fresh} /></div>}<Scoreboard m={matchup} h={h} categories={CATS} href="/my-team/matchup" /></section>}

      <section className={c.more}>
        <details>
          <summary>Rename my team</summary>
          <form action={rename}><input name="name" defaultValue={name} maxLength={40} required aria-label="Team name" /><button>Save name</button></form>
        </details>
        <details>
          <summary>MLB.TV</summary>
          <HasTv />
        </details>
        <details>
          <summary>Commissioner log</summary>
          <ul>
            {log.map((l) => <li key={l.id}><b>{fmtTime(l.at)}</b> {l.action}{typeof l.detail.reason === "string" && `: ${l.detail.reason}`}</li>)}
            {!log.length && <li>Nothing yet.</li>}
          </ul>
        </details>
      </section>
    </div>
  );
}
