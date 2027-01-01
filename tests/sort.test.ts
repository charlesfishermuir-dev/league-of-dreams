import assert from "node:assert/strict";
import { test } from "node:test";
import { byStat } from "../src/lib/by-stat.ts";

const p = (name: string, stats: Record<string, string>) => ({ name, level: 1, stats });
const order = (list: ReturnType<typeof p>[], sort: string, up = false) => [...list].sort(byStat(sort, up)).map((x) => x.name).join(" ");

test("counting stats go most first, and turn around", () => {
  const l = [p("a", { HR: "3" }), p("b", { HR: "40" }), p("c", {}), p("d", { HR: "0" })];
  assert.equal(order(l, "HR"), "b a d c");
  assert.equal(order(l, "HR", true), "d a b c");
});
test("ERA goes lowest first; short outings and blanks stay at the bottom both ways", () => {
  const l = [p("a", { ERA: "4.50", IP: "100.0" }), p("b", { ERA: "0.00", IP: "1.0" }), p("c", { ERA: "2.10", IP: "60.0" }), p("d", {})];
  assert.equal(order(l, "ERA"), "c a b d");
  assert.equal(order(l, "ERA", true), "a c b d");
});
test("AVG needs 100 at-bats to lead either way", () => {
  const l = [p("a", { AVG: ".250", AB: "400" }), p("b", { AVG: "1.000", AB: "1" }), p("c", { AVG: ".310", AB: "500" })];
  assert.equal(order(l, "AVG"), "c a b");
  assert.equal(order(l, "AVG", true), "a c b");
});
