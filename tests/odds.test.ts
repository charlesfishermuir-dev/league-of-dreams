// Run with: node --test tests/odds.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Matchup } from "../src/lib/history.ts";
import { dice, measure, normalWeek, seasonOdds, shapes, strengths, swings, weekOdds, type Left, type Model } from "../src/lib/odds.ts";

const CATS = ["R", "HR", "RBI", "SB", "AVG", "OPS", "W", "L", "SV", "K", "ERA", "WHIP"], TEAMS = [1, 2, 3, 4, 5, 6, 7, 8], WEEKS = 14;
/** A made-up league where team 1 is the best and team 8 the worst, with plenty of luck. */
const d = dice(5), line = (t: number) => { const n = () => (4.5 - t) * 0.35 + d.normal(); return { R: Math.round(35 + 8 * n()), HR: Math.round(10 + 3 * n()), RBI: Math.round(35 + 8 * n()), SB: Math.round(6 + 3 * n()), AVG: 0.25 + 0.02 * n(), OPS: 0.74 + 0.06 * n(), W: Math.max(0, Math.round(4 + 1.5 * n())), L: Math.max(0, Math.round(4 - 1.5 * n())), SV: Math.max(0, Math.round(3 + 2 * n())), K: Math.round(55 + 12 * n()), ERA: 3.8 - 0.8 * n(), WHIP: 1.25 - 0.13 * n() }; };
let id = 0;
const game = (year: number, period: number, home_id: number, away_id: number, more: Partial<Matchup> = {}): Matchup => {
  const h: Record<string, number> = line(home_id), a: Record<string, number> = line(away_id), up = CATS.map((k) => Math.sign(h[k] - a[k]) * (["L", "ERA", "WHIP"].includes(k) ? -1 : 1)), w = up.filter((x) => x > 0).length, l = up.filter((x) => x < 0).length;
  return { id: ++id, year, period, stage: "regular", home_id, away_id, home_seed: null, away_seed: null, home_w: w, home_l: l, home_t: 12 - w - l, home_stats: h, away_stats: a, winner_id: w > l ? home_id : l > w ? away_id : null, status: "final", all_play: false, ...more };
};
const season = (year: number) => Array.from({ length: WEEKS }, (_, w) => { const r = [1, ...Array.from({ length: 7 }, (_, i) => 2 + ((i + w) % 7))]; return [0, 1, 2, 3].map((i) => game(year, w + 1, r[i], r[7 - i])); }).flat();
const games = season(2027), past = [...season(2025), ...season(2026)], { list, norms } = measure([...past, ...games], CATS);
const model: Model = { cats: CATS, swings: swings(list), shapes: shapes(list), week: normalWeek(norms, CATS) }, at = (w: number) => strengths(list, TEAMS, CATS, 2027, w), run = (w: number, o = {}) => seasonOdds(model, at(w), games, w, { runs: 1500, ...o });
const total = (m: Map<number, { in: number; first: number; title: number }>, k: "in" | "first" | "title") => [...m.values()].reduce((a, x) => a + x[k], 0), near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} should be about ${b}`);

test("four teams get in, one finishes first and one wins, every time", () => {
  for (const w of [0, 5, WEEKS]) { const { odds } = run(w); near(total(odds, "in"), 4, 1e-9); near(total(odds, "first"), 1, 1e-9); near(total(odds, "title"), 1, 1e-9); }
});
test("before any games everyone has about the same chance", () => { for (const t of run(0).odds.values()) near(t.in, 0.5, 0.06); });
test("better teams get better odds, and once it's over it's certain", () => {
  const mid = run(7).odds, end = run(WEEKS).odds;
  assert.ok(mid.get(1)!.in > mid.get(8)!.in + 0.3);
  assert.deepEqual([...end.values()].map((x) => x.in).sort(), [0, 0, 0, 0, 1, 1, 1, 1]);
});
test("a team's unknowns move together, so a season can go further from plan", () => {
  const flat = { ...model, shapes: Array.from({ length: 400 }, () => CATS.map(() => d.normal())) }, wide = (m: Model) => { const o = seasonOdds(m, at(3), games, 3, { runs: 1500 }).odds; return [...o.values()].reduce((a, x) => a + x.places.reduce((b, p, i) => b + p * i * i, 0) - x.places.reduce((b, p, i) => b + p * i, 0) ** 2, 0); };
  assert.ok(wide(model) > wide(flat) * 1.02, `${wide(model)} ${wide(flat)}`);
});
test("the same results always give the same odds", () => assert.deepEqual(run(6).odds, run(6).odds));
test("a win is never worse than a loss for this week's games", () => { for (const s of run(8).swings) { assert.ok(s.homeWin >= s.homeLose - 0.04); assert.ok(s.awayWin >= s.awayLose - 0.04); } });
test("playoff results already in are final", () => {
  const top = [...run(WEEKS).odds].filter(([, x]) => x.in === 1).sort((a, b) => a[1].places.indexOf(1) - b[1].places.indexOf(1)).map(([t]) => t);
  const semi = (home_id: number, away_id: number, winner_id: number) => game(2027, WEEKS + 1, home_id, away_id, { stage: "semifinal", winner_id });
  const two = [semi(top[0], top[3], top[3]), semi(top[1], top[2], top[1])], odds = run(WEEKS, { bracket: two }).odds;
  assert.equal(odds.get(top[0])!.title, 0);
  near(odds.get(top[3])!.title + odds.get(top[1])!.title, 1, 1e-9);
  assert.equal(run(WEEKS, { bracket: [...two, game(2027, WEEKS + 2, top[1], top[3], { stage: "final", winner_id: top[3] })] }).odds.get(top[3])!.title, 1);
});

const even = { mean: CATS.map(() => 0), doubt: CATS.map(() => 0.2) }, none = { hit: 0, pit: 0 }, now = (n: number): Record<string, number> => ({ R: 30 + n, HR: 8 + n, RBI: 30 + n, SB: 5 + n, AVG: 0.25 + n / 200, OPS: 0.74 + n / 50, W: 3 + n, L: 9 - n, SV: 2 + n, K: 50 + n, ERA: 4 - n / 4, WHIP: 1.3 - n / 30 });
const side = (n: number, left: number): Left => ({ now: now(n), hit: left, pit: left }), week = (h: number, a: number, left: number) => weekOdds(model, even, even, { home: side(h, left), away: side(a, left) }, { home: { hit: 1 - left, pit: 1 - left }, away: { hit: 1 - left, pit: 1 - left } }, 3000);
test("two equal teams are even before the first pitch", () => { const o = weekOdds(model, even, even, { home: { now: {}, hit: 1, pit: 1 }, away: { now: {}, hit: 1, pit: 1 } }, { home: none, away: none }); near(o.home, o.away, 0.05); near(o.home + o.away + o.tie, 1, 1e-9); });
test("a lead is worth more the less there is left, and with nothing left it's settled", () => {
  const [early, late, done] = [0.8, 0.2, 0].map((left) => week(3, 1, left).home);
  assert.ok(0.5 < early && early < late && late < done, `${early} ${late} ${done}`);
  assert.equal(done, 1);
  assert.equal(week(1, 3, 0).cats.ERA.away, 1); // the lower ERA wins it
  assert.equal(week(2, 2, 0).tie, 1);
});
