import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPlayed, type History, type Matchup } from "./history";
import { loadConfig, must, today, type Game } from "./league";
import { loadCurrentSeason, type Period } from "./live";
import { mounds, OFF } from "./my-team";
import { measure, normalWeek, seasonOdds, shapes, strengths, swings, weekOdds, type Left, type Model, type SeasonOdds, type Strength, type Swing, type WeekOdds } from "./odds";
import { supabase } from "./supabase";

type Db = Pick<SupabaseClient, "from">;
/** Twelve hitting spots, and about 6.2 games a week for each big-league club. */
const HITTER_GAMES = 12 * 6.2;

/** What past seasons say about a week, and how good each team has been this year. */
const loadModel = cache((h: History, cats: string, year: number) => {
  const list = cats.split(","), m = measure(h.matchups, list), model: Model = { cats: list, swings: swings(m.list), shapes: shapes(m.list), week: normalWeek(m.norms, list) };
  const teams = h.teamSeasons.filter((t) => t.year === year).map((t) => t.franchise_id);
  return { model, teams, strong: (through: number) => strengths(m.list, teams, list, year, through) };
});

type Rest = { left: { hit: number; pit: number }; played: { hit: number; pit: number } };
/** How much of the week each team has left: its starting hitters' games still to come, and for pitching the days. */
export async function loadRest(db: Db, teams: number[], p: Pick<Period, "start_date" | "end_date">, now = today()): Promise<Map<number, Rest>> {
  const from = p.start_date!, to = p.end_date!, on = now < from ? from : now > to ? to : now;
  const [games, days] = await Promise.all([
    must<Game[]>(db.from("mlb_games").select("*").gte("day", from).lte("day", to).limit(1000)),
    must<{ franchise_id: number; day: string }[]>(db.from("lineup_days").select("franchise_id, day").in("franchise_id", teams).lte("day", on).order("day", { ascending: false }).limit(1000)),
  ]);
  const spots = (await Promise.all(teams.map(async (t) => {
    const day = days.find((d) => d.franchise_id === t)?.day;
    return day ? must<{ franchise_id: number; slot: string; players: { team_id: number | null; level: number } }[]>(db.from("lineup_spots").select("franchise_id, slot, players(team_id, level)").eq("franchise_id", t).eq("day", day)) : [];
  }))).flat();
  const real = games.filter((g) => !OFF.includes(g.detail ?? "")), ahead = (g: Game) => (g.day < now ? 0 : g.day > now ? 1 : g.state === "Final" ? 0 : g.state === "Live" ? 0.5 : 1);
  const tonight = real.filter((g) => g.day === now), length = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const after = now < from ? length : now > to ? 0 : Math.round((Date.parse(to) - Date.parse(now)) / 864e5) + (tonight.length ? tonight.reduce((a, g) => a + ahead(g), 0) / tonight.length : 0);
  return new Map(teams.map((t) => {
    const clubs = spots.filter((s) => s.franchise_id === t && s.slot !== "BN" && s.slot !== "IL" && !mounds(s.slot) && s.players.level === 1).map((s) => s.players.team_id), pit = { left: after / 7, played: (length - after) / 7 };
    const mine = clubs.flatMap((club) => real.filter((g) => g.home_team === club || g.away_team === club)), rest = mine.reduce((a, g) => a + ahead(g), 0);
    // With no lineup to go by, or none of the schedule in yet, hitters are taken to have as much left as pitchers.
    const hit = mine.length ? { left: rest / HITTER_GAMES, played: (mine.length - rest) / HITTER_GAMES } : pit;
    return [t, { left: { hit: hit.left, pit: pit.left }, played: { hit: hit.played, pit: pit.played } }];
  }));
}

const NOTHING: Rest = { left: { hit: 1, pit: 1 }, played: { hit: 0, pit: 0 } };
/** Each side's chance in a matchup that isn't over, going by what's happened so far, what's left and how the teams have done this year. */
function chanceOf(model: Model, strong: Map<number, Strength>, m: Matchup, rest: Map<number, Rest> | null): WeekOdds {
  const flat: Strength = { mean: model.cats.map(() => 0), doubt: model.cats.map(() => 0.4) }, side = (id: number, now: Record<string, number>): Left => ({ now: m.status === "live" ? now ?? {} : {}, ...(rest?.get(id) ?? NOTHING).left });
  return weekOdds(model, strong.get(m.home_id) ?? flat, strong.get(m.away_id) ?? flat, { home: side(m.home_id, m.home_stats), away: side(m.away_id, m.away_stats) },
    { home: (rest?.get(m.home_id) ?? NOTHING).played, away: (rest?.get(m.away_id) ?? NOTHING).played }, 4000, m.id);
}

/** A matchup's chances, or null once it's over. In the playoffs a tie goes to the higher seed. */
export async function loadChance(db: Db, h: History, m: Matchup, p: Period, cats: string[]): Promise<WeekOdds | null> {
  if (m.status === "final" || !p.start_date || !p.end_date) return null;
  const { model, strong } = loadModel(h, cats.join(","), m.year);
  if (!model.swings.length) return null;
  const o = chanceOf(model, strong((m.period ?? 1) - 1), m, await loadRest(db, [m.home_id, m.away_id], p));
  if (m.stage === "regular") return o;
  const seed = (id: number) => h.teamSeason.get(`${m.year}:${id}`)?.place ?? 99, up = seed(m.home_id) < seed(m.away_id);
  return { ...o, home: o.home + (up ? o.tie : 0), away: o.away + (up ? 0 : o.tie), tie: 0 };
}

export type OddsRow = { id: number; name: string; in: number; first: number; title: number; was: number | null; by: number[] };
export type Odds = { year: number; done: number; weeks: number; over: boolean; live: boolean; rows: OddsRow[]; swings: Swing[] };

/** Everyone's chance of making the playoffs and winning it all: now, and after each week so far. */
export const loadOdds = cache(async (): Promise<Odds | null> => {
  const { h, season, periods, matchups } = await loadCurrentSeason(), year = season.year, games = matchups.filter((m) => m.stage === "regular" && !m.all_play && m.period !== null);
  if (!games.length) return null;
  const { model, teams, strong } = loadModel(h, season.categories.join(","), year), weeks = Math.max(...games.map((m) => m.period!));
  if (!model.swings.length || !teams.length) return null;
  let done = 0;
  while (done < weeks && games.filter((m) => m.period === done + 1).every((m) => m.status === "final")) done++;
  const plain = (o: SeasonOdds) => teams.map((t) => o.get(t)!.in);
  // Past weeks don't change unless a result does, so they're only worked out again when one has.
  const mark = matchups.filter((m) => m.status === "final").map((m) => `${m.id}:${m.home_w}-${m.home_l}`).join();
  const by = await unstable_cache(async () => Array.from({ length: done + 1 }, (_x, w) => plain(seasonOdds(model, strong(w), games, w, { runs: 2000 }).odds)), ["odds-by-week-2", String(year), mark], { revalidate: 86_400 })();

  const under = matchups.filter((m) => m.status === "live"), p = periods.find((x) => x.period === under[0]?.period), config = await loadConfig();
  const rest = p?.start_date && p.end_date && config?.live ? await loadRest(supabase, [...new Set(under.flatMap((m) => [m.home_id, m.away_id]))], p).catch(() => null) : null;
  const s = strong(done), live = new Map(rest ? under.map((m) => [m.id, chanceOf(model, s, m, rest).margins]) : []);
  const { odds, swings: big } = seasonOdds(model, s, games, done, { live, bracket: matchups.filter((m) => m.stage !== "regular") });
  const champ = h.teamSeasons.some((t) => t.year === year && t.finish === "champion"), last = by.at(-1)!;
  const rows = teams.map((id, i): OddsRow => ({ id, name: h.teamSeason.get(`${year}:${id}`)!.team_name, in: odds.get(id)!.in, first: odds.get(id)!.first, title: odds.get(id)!.title, was: live.size ? last[i] : done ? by[done - 1][i] : null, by: by.map((w) => w[i]) }));
  const place = (id: number) => h.teamSeason.get(`${year}:${id}`)!, started = teams.some((t) => hasPlayed(place(t)));
  rows.sort((a, b) => (champ ? place(a.id).place - place(b.id).place : b.in - a.in || b.title - a.title || (started ? place(a.id).place - place(b.id).place : a.name.localeCompare(b.name))));
  return { year, done, weeks, over: champ, live: live.size > 0, rows, swings: big };
});

/** "64%", and never quite 0 or 100: nothing is certain until it's happened. */
export const pct = (x: number) => (x < 0.01 ? "<1%" : x > 0.99 ? ">99%" : `${Math.round(x * 100)}%`);
