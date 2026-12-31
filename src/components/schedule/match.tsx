import type { SupabaseClient } from "@supabase/supabase-js";
import { Thread } from "@/components/chat/thread";
import { chatPeople } from "@/lib/chat/people";
import { emptyThread } from "@/lib/chat/threads";
import { AutoRefresh } from "@/components/auto-refresh";
import { UpdatedLine } from "@/components/live";
import { fit, glue } from "@/lib/fit";
import type { History, Matchup } from "@/lib/history";
import { must, today } from "@/lib/league";
import { fmtDateRange, type Period, type SyncStatus } from "@/lib/live";
import { loadMatchDays, minimums } from "@/lib/matchday";
import { leaderOf } from "@/lib/matchup";
import { paint, teamLook } from "@/lib/teams";
import { Chance } from "@/components/odds/chance";
import { loadChance } from "@/lib/odds-data";
import { Watch } from "@/components/watch/watch";
import { Lineups } from "./lineups";
import { Scoreboard } from "./scoreboard";
import c from "./match.module.css";

/** One matchup, player by player: the score, its chat when `game` says which one it is on our own schedule, then both lineups side by side. */
export async function Match({ db, m, h, period, name, categories, sync, game, now = today() }: { db: Pick<SupabaseClient, "from">; m: Matchup; h: History; period: Period; name: string; categories: string[]; sync?: SyncStatus; game?: number; now?: string }) {
  const places = Object.fromEntries((await must<{ slot: string; places: number | null }[]>(db.from("lineup_slots").select("slot, places"))).map((s) => [s.slot, s.places]));
  const d = await loadMatchDays({ db, m, from: period.start_date!, to: period.end_date!, today: now, categories, places });
  const chance = await loadChance(db, h, m, period, categories).catch(() => null);
  const team = (id: number) => { const f = h.franchiseById.get(id)!; return { name: h.teamSeason.get(`${m.year}:${id}`)?.team_name ?? f.name, look: paint(teamLook(f.slug, m.year)) }; };
  const away = team(m.away_id), home = team(m.home_id), ahead = leaderOf(m), lead = ahead === m.away_id ? away : ahead === m.home_id ? home : null;
  const live = m.status === "live", [hi, lo] = lead === away ? [m.home_l, m.home_w] : [m.home_w, m.home_l], score = glue(`${hi}-${lo}${m.home_t ? `-${m.home_t}` : ""}`);
  const headline = m.status === "upcoming" ? `${away.name} vs ${home.name}` : lead ? `${lead.name} ${live ? "lead" : "won"} ${score}` : `${live ? "Level at" : "Tied"} ${score}`;

  return (
    <div className="wide">
      {live && <AutoRefresh />}
      <div className={c.head}>
        <div className="fit-box"><h1 className="big fit" style={fit(headline)}>{headline}</h1></div>
        <p><b>{name}, {fmtDateRange(period)}, {m.year}.</b>{m.status !== "upcoming" && <> {minimums([away.name, home.name], d.views[0].sides, m.status === "final")}</>}</p>
        {live && <UpdatedLine status={sync} live />}
      </div>
      {live && <Watch men={(d.views.find((v) => v.key === now)?.sides ?? []).flatMap((s, i) => s.slips.map((x) => ({ id: x.id, name: x.name, note: [away.name, home.name][i], starts: true })))} />}
      <Scoreboard m={m} h={h} categories={categories} />
      {chance && <Chance o={chance} away={away} home={home} categories={categories} live={live} />}
      {game && <Thread game={emptyThread(game, m, name, h.franchiseById)} people={chatPeople(h)} />}
      <Lineups key={d.open} views={d.views} open={d.open} started={m.status !== "upcoming"} names={[away.name, home.name]} looks={[away.look, home.look]} categories={categories} />
      {d.gap.length > 0 && <p className={c.small}>The players&apos; {d.gap.join(" and ")} {d.gap.length > 1 ? "don't" : "doesn't"} quite add up to the official score, which is the one that counts.</p>}
    </div>
  );
}
