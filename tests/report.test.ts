// Run with: node --test tests/report.test.ts
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import type { Trade } from "../src/lib/trades.ts";

type Resolve = (s: string, c: { parentURL?: string }, next: (s: string, c: object) => object) => object;
type Load = (u: string, c: { importAttributes?: object }, next: (u: string, c: object) => object) => object;
(nodeModule as unknown as { registerHooks: (h: { resolve: Resolve; load: Load }) => void }).registerHooks({
  resolve: (s, c, next) => next(/^\.\.?\/[^.]+$/.test(s) && c.parentURL?.includes("/src/") ? `${s}.ts` : s, c),
  load: (u, c, next) => next(u, u.endsWith(".json") ? { ...c, importAttributes: { type: "json" } } : c),
});
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:1";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "none";
const { grade, played, score, signed, totals } = await import("../src/lib/report.ts");

const zero = { G: 1, AB: 0, H: 0, R: 0, HR: 0, RBI: 0, SB: 0, BB: 0, HBP: 0, SF: 0, TB: 0, OUTS: 0, ER: 0, HA: 0, BBA: 0, K: 0, W: 0, L: 0, SV: 0 };
const bat = (date: string, hr: number) => ({ ...zero, date, AB: 4, H: 1 + hr, HR: hr, R: hr, RBI: 2 * hr, TB: 1 + 4 * hr }), arm = (date: string, er: number) => ({ ...zero, date, OUTS: 18, ER: er, HA: 5, BBA: 1, K: 7, W: er < 3 ? 1 : 0, L: er < 3 ? 0 : 1 });
const log = { hitting: [bat("2027-05-01", 1), bat("2027-05-02", 1), bat("2027-05-09", 0)], pitching: [arm("2027-05-02", 1)] };

test("only the days he was on the team count, first and last included", () => {
  assert.match(score(log, [["2027-05-02", "2027-05-09"]], ["OF"], true)!.did, /^1 HR, 2 RBI, 0 SB, \.375$/);
  assert.match(score(log, [["2027-05-01", "2027-05-01"], ["2027-05-09", "2027-05-10"]], ["OF"], true)!.did, /^1 HR, 2 RBI/);
  assert.equal(score(log, [["2027-06-01", "2027-06-30"]], ["OF"], true), null);
  assert.equal(score(undefined, [["2027-06-01", "2027-06-30"]], ["OF"], true), null);
});
test("a homer a day beats a pickup and going hitless doesn't", () => {
  const days = Array.from({ length: 20 }, (_, i) => `2027-05-${String(i + 1).padStart(2, "0")}`), all: [string, string][] = [[days[0], days[19]]];
  assert.ok(score({ hitting: days.map((x) => bat(x, 1)), pitching: [] }, all, ["1B"], true)!.points > 1);
  assert.ok(score({ hitting: days.map((x) => ({ ...bat(x, 0), H: 0, TB: 0 })), pitching: [] }, all, ["1B"], true)!.points < 0);
});
test("a two-way player's halves add up, and a hitter's odd inning doesn't count", () => {
  const all: [string, string][] = [["2027-05-01", "2027-05-31"]], both = score(log, all, ["OF", "SP"], true)!, h = score(log, all, ["OF"], true)!, p = score(log, all, ["SP"], false)!;
  assert.ok(h.points > 0 && p.points > 0);
  assert.ok(Math.abs(both.points - h.points - p.points) < 1e-9);
  assert.equal(both.did, `${h.did}. ${p.did}`);
});

const man = (key: string) => ({ key, id: Number(key), name: key, note: null, pick: false }), pick = (key: string) => ({ key: `pick:${key}`, name: `${key} pick`, note: null, pick: true });
const trade = (id: string, at: string, a: object[], b: object[]) => ({ id, at, pieces: 2, sides: [{ id: 1, team: "Ants", slug: "a", got: a }, { id: 2, team: "Bees", slug: "b", got: b }] }) as unknown as Trade;
const points: Record<number, number> = { 11: 5, 12: 2, 13: -1, 14: 0.5 }, find = (id: number) => (id in points ? { points: points[id], did: "" } : null);
const fate = (_: Trade, side: number, a: { id?: number; pick: boolean; key: string }) => (a.key === "pick:used" ? { id: 14, name: "Rookie", days: [["a", "b"]] as [string, string][] } : a.key === "pick:gone" ? { moved: true } : a.pick ? null : { id: a.id, days: [["a", "b"]] as [string, string][] });

test("the side whose players have done more is ahead, unless it's close", () => {
  const [g, close] = grade([trade("x", "2027-05-01", [man("11"), man("13")], [man("12")]), trade("y", "2027-05-02", [man("12")], [man("12"), man("14")])], fate, find);
  assert.deepEqual([g.ahead, g.gap, g.sides[0].total], [1, 2, 4]);
  assert.equal(close.ahead, null);
});
test("a used pick counts as the player, a pick not used yet waits, one traded on is dropped", () => {
  const [g] = grade([trade("x", "2027-05-01", [pick("used"), pick("gone")], [pick("2030-1-4")])], fate, find), [used, gone] = g.sides[0].got;
  assert.deepEqual([used.points, used.became?.name, gone.points, gone.waiting], [0.5, "Rookie", null, false]);
  assert.deepEqual(g.waiting, [2]);
  assert.ok(played(g));
  assert.ok(!played(grade([trade("z", "2027-05-01", [pick("2028-1-1")], [pick("2030-1-4")])], fate, find)[0]));
});
test("a trade that's undone counts for nobody, either time", () => {
  const list = grade([trade("back", "2027-05-09", [man("12")], [man("11")]), trade("first", "2027-05-01", [man("11")], [man("12")])], fate, find);
  assert.deepEqual(list.map((g) => [!!g.undone, !!g.undoes, played(g), g.ahead]), [[false, true, false, null], [true, false, false, null]]);
  assert.deepEqual(totals(list), []);
});
test("what one team gains the other gives up", () => {
  const t = totals(grade([trade("x", "2027-05-01", [man("11")], [man("12")]), trade("y", "2027-05-02", [man("13")], [man("14")])], fate, find));
  assert.deepEqual(t.map((x) => [x.id, x.trades, x.got, x.gave]), [[1, 2, 4, 2.5], [2, 2, 2.5, 4]]);
});
test("numbers read well", () => assert.deepEqual([3.14, -0.04, 0.04, -2.55].map(signed), ["+3.1", "0.0", "0.0", "\u22122.5"]));
