// How good the playoff odds are: replays every season with weekly results, week by week, and compares what the odds said with what happened.
//
//   node --env-file=.env scripts/odds_check.ts
//
// The ups and downs, and how teams differ, come from the other seasons only, so a season is never told about itself. 2020 had no regular season to speak of, so it's
// left out. Only reads the database, writes nothing, and takes well under a minute.
import type { Matchup, TeamSeason } from "../src/lib/history.ts";
import { measure, normalWeek, seasonOdds, shapes, strengths, swings } from "../src/lib/odds.ts";

const CATS = ["R", "HR", "RBI", "SB", "AVG", "OPS", "W", "L", "SV", "K", "ERA", "WHIP"], YEARS = [2019, 2021, 2022, 2023, 2024, 2025, 2026];
async function all<T>(table: string): Promise<T[]> {
  const out: T[] = [];
  for (let n = 0; ; n += 1000) {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${table}&offset=${n}&limit=1000`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! } });
    if (!r.ok) throw new Error(`The database answered ${r.status}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
const [matchups, seasons] = await Promise.all([all<Matchup>("matchups?select=*&order=id"), all<TeamSeason>("team_seasons?select=*&order=year,franchise_id")]);
const { list, norms } = measure(matchups, CATS), said: { year: number; name: string; week: number; odds: number; made: number; standing: boolean; title: number; won: number }[] = [];
for (const year of YEARS) {
  const others = list.filter((w) => w.year !== year), model = { cats: CATS, swings: swings(others), shapes: shapes(others), week: normalWeek(norms.filter((n) => n.year !== year), CATS) };
  const teams = seasons.filter((t) => t.year === year), ids = teams.map((t) => t.franchise_id), games = matchups.filter((m) => m.year === year && m.stage === "regular" && m.period !== null);
  for (let week = 0; week < Math.max(...games.map((g) => g.period!)); week++) {
    const { odds } = seasonOdds(model, strengths(list, ids, CATS, year, week), games, week, { runs: 2000 }), net = new Map(ids.map((t) => [t, 0]));
    for (const g of games) if (g.period! <= week) { const x = g.home_w - g.home_l; net.set(g.home_id, net.get(g.home_id)! + x); net.set(g.away_id, net.get(g.away_id)! - x); }
    const top = new Set([...ids].sort((a, b) => net.get(b)! - net.get(a)!).slice(0, 4));
    for (const t of teams) said.push({ year, name: t.team_name, week, odds: odds.get(t.franchise_id)!.in, title: odds.get(t.franchise_id)!.title, made: Number(!!t.finish), won: Number(t.finish === "champion"), standing: top.has(t.franchise_id) });
  }
}
// Going by the standings gets its best case: a team in the top four is given exactly how often such teams made it.
const mean = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0) / xs.length, off = (f: (x: (typeof said)[0]) => number) => mean(said, (x) => (f(x) - x.made) ** 2).toFixed(3);
const usual = [true, false].map((s) => mean(said.filter((x) => x.standing === s), (x) => x.made));
console.log(`Making the playoffs, average squared miss (lower is better): the odds ${off((x) => x.odds)}, going by the standings ${off((x) => usual[x.standing ? 0 : 1])}, the same chance for all ${off(() => 1 / 3)}`);
console.log(`Winning it all: the odds ${mean(said, (x) => (x.title - x.won) ** 2).toFixed(3)}, the same chance for all ${mean(said, (x) => (1 / 12 - x.won) ** 2).toFixed(3)}`);
for (const [lo, hi] of [[0, 0.05], [0.05, 0.15], [0.15, 0.3], [0.3, 0.45], [0.45, 0.6], [0.6, 0.75], [0.75, 0.85], [0.85, 0.95], [0.95, 0.99], [0.99, 1.01]]) {
  const b = said.filter((x) => x.odds >= lo && x.odds < hi);
  console.log(`  said about ${Math.round(100 * mean(b, (x) => x.odds))}%: happened ${Math.round(100 * mean(b, (x) => x.made))}% of the time (${b.length} team-weeks, ${new Set(b.map((x) => x.year + x.name)).size} teams)`);
}
// The ones that got away: given 90% or better at some point, and missed.
for (const key of new Set(said.filter((x) => x.odds >= 0.9 && !x.made).map((x) => `${x.year} ${x.name}`))) console.log(`  ${key} missed: ${said.filter((x) => `${x.year} ${x.name}` === key && x.odds >= 0.9).map((x) => `${(100 * x.odds).toFixed(1)}% after week ${x.week}`).join(", ")}`);
