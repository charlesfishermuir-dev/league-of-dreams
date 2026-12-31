import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { Go } from "@/components/admin/go";
import { fmtChance, LOTTERY_SPOTS, pickProbabilities, playoffSlots, upcomingLottery } from "@/lib/draft";
import { fmtRecord, loadHistory } from "@/lib/history";
import { fmtTime, must, today } from "@/lib/league";
import { requireAdmin } from "@/lib/supabase-server";
import { list, paint, teamLook } from "@/lib/teams";
import { cancelLotterySchedule, runLottery, saveLotteryOdds, scheduleLottery } from "../actions";

export default async function AdminLottery({ searchParams }: { searchParams: Promise<Said> }) {
  const { supabase } = await requireAdmin(), sp = await searchParams;
  const [h, saved, drafts, schedules] = await Promise.all([
    loadHistory(), must<{ seed: number; balls: number | null }[]>(supabase.from("lottery_odds").select("seed, balls").order("seed")),
    must<{ year: number }[]>(supabase.from("drafts").select("year")), must<{ year: number; run_at: string; last_error: string | null }[]>(supabase.from("lottery_schedule").select("*")),
  ]);
  const odds = saved.map((o) => ({ seed: o.seed, balls: o.balls === null ? null : Number(o.balls) })), up = upcomingLottery(h, odds), year = up.draftYear;
  const drawn = drafts.some((d) => d.year === year), set = schedules.find((x) => x.year === year);
  const first = up.oddsSet ? pickProbabilities(up.entrants.map((e) => e.balls!)).map((p) => p[0]) : null;
  // The time already picked, as the form's own boxes want it: 2027-01-20 and 19:30, in Central time.
  const [day, time] = set ? new Date(set.run_at).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).split(" ") : [today(), "12:00"];
  const played = up.entrants.some((e) => e.ts.wins + e.ts.losses + e.ts.ties > 0);
  const names = (l: { team_name: string }[]) => list(l.map((t) => t.team_name));
  return (
    <div className="wide">
      <Flash sp={sp} saved="Saved." deleted="The lottery isn't scheduled any more." />
      <div className={a.top}>
        <h1 className="big">{drawn ? `The ${year} lottery is done` : set ? `The ${year} lottery is set` : up.complete ? `The ${year} lottery isn't set` : `No ${year} lottery yet`}</h1>
        <p>{drawn ? "The picks are on the site, and it can't be drawn again. You can still change the odds for next time." : set ? `It draws itself ${fmtTime(set.run_at)}. A countdown is on the home page and the Draft page.` : up.complete ? "Check the odds, then pick a time or draw it yourself." : `It can be drawn once the ${up.basedOn} season is over.`}</p>
        <p className={a.links}><Link href={drawn ? `/draft/${year}` : "/draft"}>{drawn ? "See the results" : "See the Draft page"}</Link></p>
      </div>

      {!drawn && (
        <section className={a.sec}>
          <h2 className="big">Pick a time</h2>
          <p>It draws itself at that minute, and everyone watching the countdown sees the picks come out.</p>
          {set?.last_error && <p><b>It was due but hasn&apos;t been drawn: {set.last_error}</b> It tries again every minute.</p>}
          <form key={set?.run_at ?? ""} action={scheduleLottery} className={a.form}>
            <input type="hidden" name="year" value={year} />
            <label>Day<input type="date" name="day" required defaultValue={day} /></label><label>Time<small>Central time</small><input type="time" name="time" required defaultValue={time.slice(0, 5)} /></label>
            <Go className={a.go}>{set ? "Change the time" : "Set the time"}</Go>
          </form>
          {set && <details className={a.more}><summary>Cancel it</summary><form action={cancelLotterySchedule}><input type="hidden" name="year" value={year} /><Go className={a.plain}>Yes, cancel it</Go></form></details>}
          {up.complete && up.oddsSet && (
            <details className={a.more}>
              <summary>Draw it right now</summary>
              <p>Picks 1 to 8 are drawn among {names(up.entrants.map((e) => e.ts))}. Picks 9 to 12 go to {names(playoffSlots(h, up.basedOn))}.</p>
              <p><b>This happens once.</b> The result goes on the site right away and can&apos;t be drawn again, so do it when the league is watching.</p>
              <form action={runLottery} className={a.form}><input type="hidden" name="year" value={year} /><label>Type {year}<input name="confirm" required autoComplete="off" inputMode="numeric" /></label><Go className={a.go}>Draw the lottery</Go></form>
            </details>
          )}
        </section>
      )}

      <section className={a.sec}>
        <h2 className="big">Odds</h2>
        <p>How many balls each team gets. Any numbers work, because only their size next to each other matters.{!drawn && !up.complete && (played ? " The teams are in the order of the standings right now." : ` The teams will fall into order once the ${up.basedOn} season starts.`)}</p>
        <form action={saveLotteryOdds}>
          <ol className={a.odds}>
            {Array.from({ length: LOTTERY_SPOTS }, (_, i) => {
              const e = up.entrants[i];
              return (
                <li key={i} style={played && e ? paint(teamLook(h.franchiseById.get(e.ts.franchise_id)?.slug ?? "", e.ts.year)) : undefined}>
                  <label htmlFor={`seed${i + 1}`}><b>{played && e ? e.ts.team_name : i ? `Team ${i + 1}` : "Team 1, the worst record"}</b><small>{played && !i && "Worst record. "}{played && e && `${fmtRecord(e.ts.wins, e.ts.losses, e.ts.ties)} in ${e.ts.year}. `}{first && `${fmtChance(first[i])} for the first pick.`}</small></label>
                  <input id={`seed${i + 1}`} name={`seed${i + 1}`} inputMode="decimal" autoComplete="off" defaultValue={odds[i]?.balls ?? ""} />
                </li>
              );
            })}
          </ol>
          <Go className={a.go}>Save the odds</Go>
        </form>
      </section>
    </div>
  );
}
