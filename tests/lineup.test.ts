// Run with: node --test tests/lineup.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, choices, fill, problems, takers, type Places, type Plays, type Spot } from "../src/lib/lineup.ts";

const places: Places = { C: 1, "1B": 1, UT: 2, SP: 2, BN: null, IL: 1 };
const p = (id: number, slot: string, fits: string[], plays: Plays = "likely", more: Partial<Spot> = {}): Spot =>
  ({ id, name: `P${id}`, slot, fits: [...fits, "BN", ...(more.il ? ["IL"] : [])], locked: false, il: false, plays, ...more });
const count = (s: Spot[], slot: string) => s.filter((x) => x.slot === slot).length;

test("a starter is offered bench players who can play his spot, the surest first", () => {
  const s = [p(1, "1B", ["1B", "UT"]), p(2, "BN", ["1B", "UT"], "no"), p(3, "BN", ["C", "UT"]), p(4, "BN", ["1B", "UT"], "yes")];
  assert.deepEqual(choices(s, places, 1).filter((c) => c.other).map((c) => c.other), [4, 2]);
});

test("two starters trade places only when both fit", () => {
  const s = [p(1, "1B", ["1B", "UT"]), p(2, "UT", ["1B", "UT"]), p(3, "UT", ["C", "UT"])];
  assert.deepEqual(choices(s, places, 1).filter((c) => c.other).map((c) => c.change), [{ 1: "UT", 2: "1B" }]);
});

test("open spots are offered, full ones aren't", () => {
  const s = [p(1, "BN", ["1B", "UT"]), p(2, "UT", ["UT"])];
  assert.deepEqual(choices(s, places, 1).filter((c) => !c.other).map((c) => c.to), ["1B", "UT"]);
});

test("locked players never move, and nobody trades with one", () => {
  const s = [p(1, "1B", ["1B"], "yes", { locked: true }), p(2, "BN", ["1B"])];
  assert.deepEqual(choices(s, places, 1), []);
  assert.deepEqual(choices(s, places, 2), []);
});

test("only injured players can go to the injured list, and only while there's room", () => {
  const hurt = p(1, "BN", ["1B"], "no", { il: true });
  assert.ok(choices([hurt], places, 1).some((c) => c.to === "IL"));
  assert.ok(!choices([hurt, p(2, "IL", ["C"], "no", { il: true })], places, 1).some((c) => c.to === "IL"));
  assert.ok(!choices([p(3, "BN", ["1B"])], places, 3).some((c) => c.to === "IL"));
});

test("a healthy player leaving the injured list sends the starter to the bench", () => {
  const s = [p(1, "IL", ["1B"]), p(2, "1B", ["1B"])];
  assert.deepEqual(choices(s, places, 1).find((c) => c.other)?.change, { 1: "1B", 2: "BN" });
});

test("no choice ever overfills a spot or puts someone where he can't play", () => {
  const s = [p(1, "1B", ["1B", "UT"]), p(2, "UT", ["C", "UT"]), p(3, "UT", ["1B", "UT"]), p(4, "C", ["C", "UT"]), p(5, "BN", ["C", "1B", "UT"]), p(6, "IL", ["1B", "UT"], "no", { il: true }), p(7, "BN", ["SP"])];
  for (const me of s) for (const c of choices(s, places, me.id)) {
    const after = apply(s, c.change);
    for (const [slot, n] of Object.entries(places)) if (n != null) assert.ok(count(after, slot) <= n, `${slot} overfilled by ${JSON.stringify(c)}`);
    for (const x of after) if (x.slot !== s.find((o) => o.id === x.id)!.slot) assert.ok(x.fits.includes(x.slot));
  }
});

test("problems name a spot only when the bench can help, and use each bench player once", () => {
  const s = [p(1, "1B", ["1B", "UT"], "no"), p(2, "UT", ["UT"], "no"), p(3, "UT", ["UT"], "yes"), p(4, "C", ["C"], "no", { locked: true }), p(5, "BN", ["1B", "UT"], "yes")];
  assert.deepEqual(problems(s, places), [{ slot: "1B", who: 1, fix: 5 }]);
});

test("an open spot and an injured starter are both problems", () => {
  const s = [p(1, "C", ["C"], "likely", { il: true }), p(2, "BN", ["C"]), p(3, "BN", ["1B"]), p(4, "BN", ["SP"], "no")];
  assert.deepEqual(problems(s, places).map((x) => [x.slot, x.who]), [["C", 1], ["1B", null]]);
});

test("filling open spots shifts players around to seat everyone it can, and leaves set starters alone", () => {
  const s = [p(1, "BN", ["1B", "UT"], "yes"), p(2, "BN", ["1B"]), p(3, "UT", ["UT"]), p(4, "BN", ["C"], "likely", { il: true }), p(5, "BN", ["SP"], "likely", { locked: true })];
  assert.deepEqual(fill(s, places), { 1: "UT", 2: "1B" });
});

test("players sure to play are seated before players who aren't", () => {
  assert.deepEqual(fill([p(1, "BN", ["C"], "no"), p(2, "BN", ["C"], "yes")], places), { 2: "C" });
});

test("an open spot is offered to the bench only, injured players last", () => {
  const s = [p(1, "BN", ["C"], "likely", { il: true }), p(2, "BN", ["C"], "no"), p(3, "UT", ["C", "UT"]), p(4, "BN", ["C"], "yes")];
  assert.deepEqual(takers(s, "C").map((x) => x.id), [4, 2, 1]);
});
