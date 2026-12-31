// Run with: node --test tests/up.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { follow, HOLD, readUp, watchUrl, type Following, type RawUp, type Role, type UpGame } from "../src/lib/up.ts";

const raw = (inningState: string, more: Partial<RawUp> = {}): RawUp => ({
  gamePk: 5, status: { abstractGameState: "Live", detailedState: "In Progress" }, teams: { away: { team: { abbreviation: "CWS" }, score: 2 }, home: { team: { abbreviation: "DET" }, score: 3 } },
  linescore: { currentInningOrdinal: "3rd", inningState, outs: 1, offense: { batter: { id: 1 }, onDeck: { id: 2 }, pitcher: { id: 3 } }, defense: { pitcher: { id: 4 } } }, ...more });
const game = (pk: number, men: [number, Role][], only: string | null = null): UpGame => ({ pk, score: "", when: "", only, national: null, men });
const none: Following = { pk: null, id: null, batted: 0 }, mine = new Set([1, 2, 3, 4]);

test("who's up in the middle of an inning and between innings", () => {
  const [g] = readUp([raw("Top")]);
  assert.deepEqual(g.men, [[1, "bat"], [4, "pitch"], [2, "deck"], [3, "rest"]]);
  assert.equal(`${g.when}. ${g.score}`, "Top of the 3rd, 1 out. CWS 2, DET 3");
  const [b] = readUp([raw("Middle")]);
  assert.deepEqual(b.men, [[1, "first"], [4, "break"], [2, "second"], [3, "rest"]]);
  assert.equal(b.when, "Middle of the 3rd");
});
test("nobody's up in a delay, warmups or a game that's over", () => {
  assert.deepEqual(readUp([raw("Top", { status: { abstractGameState: "Live", detailedState: "Delayed: Rain" } })])[0].men, []);
  assert.equal(readUp([raw("Top", { status: { abstractGameState: "Live", detailedState: "Warmup" } }), raw("Top", { status: { abstractGameState: "Final", detailedState: "Final" } })]).length, 0);
  assert.equal(readUp([raw("Top", { status: { abstractGameState: "Live", detailedState: "Manager challenge: Tag play" } })])[0].men.length, 4);
});
test("a pitcher who's also batting is listed once, at bat", () => {
  const l = raw("Top").linescore!;
  assert.deepEqual(readUp([raw("Top", { linescore: { ...l, offense: { ...l.offense, pitcher: { id: 1 } } } })])[0].men.filter(([id]) => id === 1), [[1, "bat"]]);
});
test("games MLB.TV doesn't have are named, and never followed", () => {
  const tv = (name: string, availabilityCode: string) => ({ type: "TV", name, language: "en", availability: { availabilityCode } });
  assert.equal(readUp([raw("Top", { broadcasts: [tv("Apple TV", "exclusive"), tv("Apple TV", "exclusive")] })])[0].only, "Apple TV");
  assert.equal(readUp([raw("Top", { broadcasts: [tv("FOX", "national")] })])[0].national, "FOX");
  assert.equal(follow(none, [game(9, [[1, "bat"]], "Apple TV")], mine, 1e6).pk, null);
});
test("the window goes to a hitter first, then a pitcher, then whoever's on deck", () => {
  assert.equal(follow(none, [game(7, [[2, "deck"]]), game(8, [[3, "pitch"]]), game(9, [[1, "bat"]])], mine, 1e6).pk, 9);
  assert.equal(follow(none, [game(7, [[2, "deck"]]), game(8, [[3, "pitch"]])], mine, 1e6).pk, 8);
  assert.equal(follow(none, [game(7, [[99, "bat"]])], mine, 1e6).pk, null);
});
test("it stays for the whole at-bat and a little after, then moves", () => {
  let s = follow(none, [game(9, [[1, "bat"]])], mine, 1e6);
  s = follow(s, [game(9, [[1, "bat"]]), game(8, [[2, "bat"]])], mine, 1e6 + 90_000);
  assert.equal(s.pk, 9);
  assert.equal(follow(s, [game(9, []), game(8, [[2, "bat"]])], mine, 1e6 + 90_000 + HOLD - 1).pk, 9);
  assert.equal(follow(s, [game(9, []), game(8, [[2, "bat"]])], mine, 1e6 + 90_000 + HOLD).pk, 8);
});
test("a hitter takes over from a pitcher, but someone on deck doesn't", () => {
  const s: Following = { pk: 8, id: 3, batted: 0 };
  assert.equal(follow(s, [game(8, [[3, "pitch"]]), game(9, [[1, "deck"]])], mine, 1e6).pk, 8);
  assert.equal(follow(s, [game(8, [[3, "pitch"]]), game(9, [[1, "bat"]])], mine, 1e6).pk, 9);
  assert.equal(follow(s, [], mine, 1e6).pk, 8);
});
test("the address is MLB's own", () => assert.equal(watchUrl(824239), "https://www.mlb.com/tv/g824239"));
