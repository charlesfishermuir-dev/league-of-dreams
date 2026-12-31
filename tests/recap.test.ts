// Run with: node --test tests/recap.test.ts
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import type { History, Matchup, TeamSeason } from "../src/lib/history.ts";
import type { Period } from "../src/lib/live.ts";

// The site's own files leave ".ts" off their imports, and the database client wants an address even though nothing here calls it.
type Resolve = (s: string, c: { parentURL?: string }, next: (s: string, c: object) => object) => object;
(nodeModule as unknown as { registerHooks: (h: { resolve: Resolve }) => void }).registerHooks({ resolve: (s, c, next) => next(/^\.\.?\/[^.]+$/.test(s) && c.parentURL?.includes("/src/") ? `${s}.ts` : s, c) });
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:1";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "none";
const { finishedWeeks, tableAfter, writeRecap } = await import("../src/lib/recap.ts");
const { isRecapOf, recapSlug } = await import("../src/lib/news.ts");

const CATS = ["R", "HR", "RBI", "SB", "AVG", "OPS", "W", "L", "SV", "K", "ERA", "WHIP"], TEAMS = ["Ants", "Bees", "Cats", "*Dogs*", "Elks", "Foxes"];
const line = (n: number) => ({ R: 40 + n, HR: 10 + n, RBI: 40 + n, SB: 5 + n, AVG: 0.25 + n / 1000, OPS: 0.7 + n / 1000, W: 3 + n, L: 20 - n, SV: 2 + n, K: 60 + n, ERA: 5 - n / 10, WHIP: 1.5 - n / 100 });
let id = 0;
const game = (period: number, home_id: number, away_id: number, [w, l, t]: number[], more: Partial<Matchup> = {}): Matchup => ({
  id: ++id, year: 2027, period, stage: "regular", home_id, away_id, home_seed: null, away_seed: null, home_w: w, home_l: l, home_t: t, home_stats: line(home_id), away_stats: line(away_id),
  winner_id: w > l ? home_id : l > w ? away_id : null, status: "final", all_play: false, ...more });
const league = (matchups: Matchup[], past: Partial<TeamSeason>[] = []): [History, number, number, Period[], Matchup[]] => {
  const franchises = TEAMS.map((name, i) => ({ id: i + 1, slug: name, name, active: true })), teamSeasons = [...franchises.map((f) => ({ year: 2027, franchise_id: f.id, team_name: f.name })), ...past] as TeamSeason[];
  const h = { franchises, teamSeasons, matchups, seasons: [{ year: 2027, categories: CATS }], managers: [], awards: [], franchiseById: new Map(franchises.map((f) => [f.id, f])), teamSeason: new Map(teamSeasons.map((t) => [`${t.year}:${t.franchise_id}`, t])) } as unknown as History;
  return [h, 2027, 1, [1, 2, 3, 4, 5].map((period) => ({ year: 2027, period, label: `Week ${period}`, start_date: "2027-04-05", end_date: "2027-04-11", is_playoffs: false })), matchups];
};
const recap = (week: number, ms: Matchup[], past?: Partial<TeamSeason>[]) => { const [h, y, , p, m] = league(ms, past); return writeRecap(h, y, week, p, m); };

test("nothing is written until every game is final", () => {
  const ms = [game(1, 2, 1, [12, 0, 0]), game(1, 4, 3, [12, 0, 0], { status: "live" })];
  assert.equal(recap(1, ms), null);
  assert.equal(recap(2, ms), null);
  assert.equal(finishedWeeks(league(ms)[3], ms).length, 0);
});
test("the lead names the biggest and closest wins, and shares it when two are level", () => {
  const r = recap(1, [game(1, 6, 1, [12, 0, 0]), game(1, 5, 2, [7, 5, 0]), game(1, 3, 4, [6, 6, 0])])!;
  assert.equal(r.title, "Week 1: Foxes swept Ants");
  assert.match(r.body, /^Foxes swept Ants 12-0 for the biggest win of the week\. The closest win was Elks over Bees 7-5\. Cats and \\\*Dogs\\\* tied 6-6\./);
  assert.match(recap(1, [game(1, 6, 1, [8, 4, 0]), game(1, 5, 2, [7, 3, 2])])!.body, /^Two teams shared the biggest win of the week: Foxes over Ants 8-4 and Elks over Bees 7-3-2\./);
});
test("a week with no winner still reads right", () => {
  const r = recap(1, [game(1, 1, 2, [6, 6, 0]), game(1, 3, 4, [5, 5, 2])])!;
  assert.equal(r.title, "Week 1: every matchup ended tied");
  assert.ok(r.body.startsWith("Every matchup ended tied.\n"));
});
test("an old week only knows what had happened by then", () => {
  const first = [game(1, 6, 1, [12, 0, 0]), game(1, 5, 2, [12, 0, 0])], later = [game(2, 1, 6, [12, 0, 0]), game(2, 2, 5, [12, 0, 0])];
  const alone = recap(1, [...first, ...later.map((m) => ({ ...m, status: "upcoming" as const, winner_id: null, home_w: 0, home_l: 0 }))])!.body;
  assert.equal(recap(1, [...first, ...later])!.body, alone);
  assert.match(alone, /\*\*Elks\*\* started in first at 12-0-0, level with Foxes but ahead on the tiebreaker\./);
});
test("standings: percentage, then games among the tied teams, then wins", () => {
  const ids = [1, 2, 3, 4];
  // 1 and 2 finish level at 12-12; 2 beat 1.
  const ms = [game(1, 2, 1, [7, 5, 0]), game(2, 1, 3, [7, 5, 0]), game(2, 4, 2, [7, 5, 0])];
  assert.deepEqual(tableAfter(ids, ms, 2).map((p) => p.id), [4, 2, 1, 3]);
  assert.deepEqual(tableAfter(ids, ms, 1).map((p) => p.id)[0], 2);
});
test("records and streaks", () => {
  const ms = [1, 2, 3].flatMap((w) => [game(w, 6, 1, [12, 0, 0])]), r = recap(3, [...ms, game(3, 5, 2, [7, 5, 0], { home_stats: { ...line(5), HR: 40 } })])!.body;
  assert.match(r, /\*\*Elks\*\* set the record for home runs in a week since 2027, with 40\. The old one was 16, by Foxes in week 1, 2027\./);
  assert.match(r, /\*\*Foxes\*\* won for the 3rd week in a row\./);
  assert.match(r, /\*\*Ants\*\* lost for the 3rd week in a row\./);
  assert.match(r, /It was the 3rd sweep/);
});
test("a tied championship goes to the higher seed, and titles are counted up to then", () => {
  const f = game(4, 1, 2, [6, 6, 0], { stage: "final", winner_id: 1 }), won = (year: number) => ({ year, franchise_id: 1, team_name: "Ants", finish: "champion" as const });
  assert.match(recap(4, [f])!.body, /^The championship ended tied, 6-6, and Ants won it over Bees as the higher seed\. It's the team's first title\./);
  assert.match(recap(4, [f], [won(2025), won(2026)])!.body, /It's the team's 3rd title, and the 3rd in a row\./);
  assert.match(recap(4, [f], [won(2020)])!.body, /It's the team's 2nd title, and the first since 2020\./);
});
test("a saved recap is matched to its own week only", () => {
  assert.ok(isRecapOf(recapSlug(2027, 1), 2027, 1) && isRecapOf("recap-2027-week-1-2", 2027, 1));
  assert.ok(!isRecapOf(recapSlug(2027, 12), 2027, 1) && !isRecapOf(recapSlug(2026, 1), 2027, 1));
});
