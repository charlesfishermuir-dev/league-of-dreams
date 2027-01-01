// Run with: node --test tests/fresh.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, behind, clock } from "../src/lib/fresh.ts";

const t = (hhmm: string) => `2027-07-04T${hhmm}:00Z`, at = (hhmm: string) => Date.parse(t(hhmm)), f = { at: t("20:00"), due: t("18:10"), limit: 6, missing: 0 };
test("fresh scores during games are fine", () => assert.equal(behind(f, at("20:04")), false));
test("seven minutes without an update during games is behind", () => assert.equal(behind(f, at("20:07")), true));
test("old scores are fine with no games on", () => { assert.equal(behind({ ...f, due: null }, at("23:00")), false); assert.equal(behind({ ...f, due: t("23:30") }, at("23:00")), false); });
test("the first minutes after first pitch get the same slack", () => { assert.equal(behind({ ...f, at: t("15:00"), due: t("20:00") }, at("20:05")), false); assert.equal(behind({ ...f, at: t("15:00"), due: t("20:00") }, at("20:07")), true); });
test("never updated, with games on, is behind", () => assert.equal(behind({ ...f, at: null }, at("20:00")), true));
test("says how long ago, then the time, then the date", () => {
  assert.equal(ago(f.at, at("20:00")), "just now");
  assert.equal(ago(f.at, at("20:12")), "12 min ago");
  assert.equal(ago(f.at, at("22:30")).replace(/\s/g, " "), "3:00 PM CT");
  assert.equal(clock(f.at, Date.parse("2027-07-06T20:00:00Z")).replace(/\s/g, " "), "Jul 4, 3:00 PM CT");
});
