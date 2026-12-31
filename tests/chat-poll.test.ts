import assert from "node:assert/strict";
import { test } from "node:test";
import { isClosed, tally } from "../src/lib/chat/poll.ts";

const poll = { options: ["Sat", "Sun", "Mon"], multi: true, closes: null };
const v = (franchise_id: number, option: number) => ({ franchise_id, option });

test("counts teams per choice, and each team once in the total", () => {
  const t = tally(poll, [v(2, 0), v(2, 1), v(5, 1)]);
  assert.deepEqual(t.options.map((o) => o.teams), [[2], [2, 5], []]);
  assert.equal(t.voted.size, 2);
  assert.equal(t.most, 2);
  assert.equal(tally(poll, []).most, 0);
});

test("closes at its time and not before", () => {
  const at = "2027-02-01T12:00:00Z", t = Date.parse(at);
  assert.equal(isClosed(poll), false);
  assert.equal(isClosed({ ...poll, closes: at }, t - 1), false);
  assert.equal(isClosed({ ...poll, closes: at }, t), true);
});
