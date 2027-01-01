// Run with: node --test tests/savant.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { enough, EXTRA, fmtReal, inWords, owed, readCsv, shape, shapePitches, STATS, type Group } from "../src/lib/savant.ts";

const file = (rows: Record<string, string | number>[]) => { const k = Object.keys(rows[0]); return "\uFEFF" + [k.map((x) => `"${x}"`).join(","), ...rows.map((r) => k.map((x) => `"${r[x]}"`).join(","))].join("\n"); };
const numbers = (g: Group, more: Record<string, string | number>) => ({ "last_name, first_name": "Ohtani, Shohei", player_id: 660271, ...Object.fromEntries([...EXTRA[g], ...STATS[g].map((s) => s.key)].map((k) => [k, ""])), ...more });
const ranks = (g: Group, more: Record<string, string | number>) => ({ player_id: 660271, ...Object.fromEntries(STATS[g].map((s) => [s.rank, ""])), ...more });

test("names with commas stay in one cell, and a missing column is an error", () => {
  const rows = readCsv('\uFEFF"last_name, first_name","player_id"\r\n"Judge, Aaron",592450\r\n', ["player_id"]);
  assert.deepEqual(rows, [{ "last_name, first_name": "Judge, Aaron", player_id: "592450" }]);
  assert.throws(() => readCsv("<html>busy</html>", ["player_id"]), /no player_id/);
});

test("a season with no games yet is empty, not an error", () => {
  const head = (r: Record<string, unknown>) => Object.keys(r).map((k) => `"${k}"`).join(",");
  assert.equal(shape("hitting", head(numbers("hitting", {})), head(ranks("hitting", {}))).size, 0);
});

test("a hitter below his expected OPS is owed, blanks stay blank", () => {
  const s = shape("hitting", file([numbers("hitting", { pa: 618, batting_avg: ".275", on_base_plus_slg: "0.880", xba: ".286", xobp: ".372", xslg: ".552", exit_velocity_avg: "93.3" })]), file([ranks("hitting", { exit_velocity: 97 })])).get(660271)!;
  assert.equal(fmtReal("OPS", owed("hitting", s)), ".044");
  assert.deepEqual([s.n, s.stats, s.ranks], [618, { exit_velocity_avg: 93.3 }, { exit_velocity_avg: 97 }]);
});

test("a pitcher below his expected ERA was lucky", () => {
  const s = shape("pitching", file([numbers("pitching", { pa: 340, p_era: "1.79", xera: 2.74 })]), file([ranks("pitching", {})])).get(660271)!;
  assert.equal(owed("pitching", s)!.toFixed(2), "-0.95");
  assert.equal(enough([s, { ...s, n: 894 }]), 179);
});

test("the line on a player's card", () => {
  const s = { id: 1, n: 300, stats: {}, ranks: {}, real: { OPS: 0.88 }, fair: { OPS: 0.924 } }, arm = { ...s, real: { ERA: 1.79 }, fair: { ERA: 2.74 } };
  assert.equal(inWords("hitting", s, 146), "Unlucky: expected OPS .924");
  assert.equal(inWords("pitching", arm, 146, 2026), "Lucky: expected 2026 ERA 2.74");
  assert.equal(inWords("hitting", { ...s, real: { OPS: 0.92 } }, 146), "Expected OPS .924");
  assert.equal(inWords("hitting", s, 301), undefined);
  assert.equal(inWords("hitting", undefined, 0), undefined);
});

test("pitches come out most used first, with their speeds", () => {
  const p = (pitch_type: string, pitch_name: string, pitch_usage: number) => ({ player_id: 1, pitch_type, pitch_name, pitch_usage, ba: "0.2", est_ba: "0.21", whiff_percent: 30 });
  const list = shapePitches(file([p("ST", "Sweeper", 29), p("FF", "4-Seam Fastball", 45)]), file([{ pitcher: 1, ff_avg_speed: 97.8, st_avg_speed: "" }])).get(1)!;
  assert.deepEqual(list.map((x) => [x.name, x.share, x.speed]), [["Four-seamer", 45, 97.8], ["Sweeper", 29, undefined]]);
});
