// Run with: node --test tests/rankings.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { elapsed, expect, rate, type Entry, type Forecast } from "../src/lib/rankings.ts";

const hitter = (id: number, pos: string[], s: number, more = {}): Entry => ({ id, pos, line: { AB: 500, R: 50 + s, HR: 10 + s / 3, RBI: 50 + s, SB: 5, AVG: 0.25, OPS: 0.72 + s / 500, ...more } });
/** A league's worth: plenty of everyone, but catchers fall off faster. */
const league = (): Entry[] => [
  ...["1B", "2B", "3B", "SS", "OF", "OF", "OF"].flatMap((p, k) => Array.from({ length: 50 }, (_, i) => hitter(1000 * (k + 1) + i, [p], 50 - i))),
  ...Array.from({ length: 50 }, (_, i) => hitter(9000 + i, ["C"], 20 - i)),
  ...Array.from({ length: 120 }, (_, i): Entry => ({ id: 20000 + i, pos: ["SP"], line: { IP: 180 - i, W: 14 - i / 10, L: 8, SV: 0, K: 200 - i, ERA: 3 + i / 60, WHIP: 1.05 + i / 300 } })),
  ...Array.from({ length: 120 }, (_, i): Entry => ({ id: 30000 + i, pos: ["RP"], line: { IP: 60, W: 3, L: 3, SV: Math.max(0, 40 - i), K: 65, ERA: 3 + i / 60, WHIP: 1.1 + i / 300 } })),
];
const by = (list: Entry[]) => new Map(rate(list).map((r) => [r.id, r]));

test("the same bat is worth more at a thin position", () => {
  const r = by([...league(), hitter(1, ["C"], 20), hitter(2, ["OF"], 20)]);
  assert.ok(r.get(1)!.value > r.get(2)!.value + 0.5);
});
test("categories add up to the rating, and ranks run in order", () => {
  const list = rate(league());
  for (const r of list) assert.ok(Math.abs(Object.values(r.cats).reduce((a, b) => a + b, 0) - r.value) < 1e-9);
  list.forEach((r, i) => assert.equal(r.rank, i + 1));
});
test("a regular who's no better than a pickup still ranks ahead of someone who hardly plays", () => {
  const r = by([...league(), hitter(1, ["OF"], -5), { ...hitter(2, ["OF"], 0), line: { AB: 10, R: 1, HR: 0, RBI: 1, SB: 0, AVG: 0.2, OPS: 0.5 } }]);
  assert.ok(r.get(1)!.value < r.get(2)!.value && r.get(2)!.value <= 0);
  assert.ok(r.get(1)!.rank < r.get(2)!.rank);
});
test("losses, ERA and WHIP count against a pitcher", () => {
  const p = (id: number, more = {}): Entry => ({ id, pos: ["SP"], line: { IP: 170, W: 10, L: 8, SV: 0, K: 170, ERA: 3.6, WHIP: 1.2, ...more } }), r = by([...league(), p(1), p(2, { L: 14 }), p(3, { ERA: 5 }), p(4, { WHIP: 1.5 })]);
  for (const id of [2, 3, 4]) assert.ok(r.get(id)!.value < r.get(1)!.value);
});
test("a two-way player gets credit for both jobs", () => {
  const bat = hitter(1, ["SP"], 45), arm = { IP: 170, W: 14, L: 5, SV: 0, K: 200, ERA: 2.8, WHIP: 1 }, r = by([...league(), { ...bat, line: { ...bat.line, ...arm } }, hitter(2, [], 45)]);
  assert.ok(r.get(1)!.value > r.get(2)!.value + 2);
});
test("the forecast leans on this season more as it goes on", () => {
  const f: Forecast = [500, [0.14, 0.04, 0.13, 0.02, 0.25, 0.75], [900, 900, 900, 900, 900, 900]], hot = (ab: number) => ({ AB: ab, R: ab * 0.2, HR: ab * 0.1, RBI: ab * 0.2, SB: 0, AVG: 0.35, OPS: 1.1 });
  const avg = [expect("hit", f, {}, 0), expect("hit", f, hot(100), 0.2), expect("hit", f, hot(400), 0.8)].map((l) => l.AVG!);
  assert.equal(avg[0], 0.25);
  assert.ok(avg[0] < avg[1] && avg[1] < avg[2] && avg[2] < 0.35);
  assert.equal(elapsed([]), 0);
});
test("the prospect file has everyone once, best first, for the same year as the forecast", async () => {
  const { readFileSync } = await import("node:fs"), read = (n: string) => JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url), "utf8"));
  const p = read("prospects"), five = p.players.map((x: number[]) => x[3]), ids = p.players.map((x: number[]) => x[0]);
  assert.equal(p.year, read("outlook").year);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(five.every((v: number, i: number) => v >= 0 && (!i || v <= five[i - 1])));
});
