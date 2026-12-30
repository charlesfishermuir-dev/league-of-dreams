// Rates minor leaguers, writing data/prospects.json for the Rankings page.
//
//   node scripts/prospects.ts          # writes the file
//   node scripts/prospects.ts --test   # how well the same method would have called past prospects, against simpler ways
//
// Run it once a year after scripts/minors_fetch.py and scripts/outlook.ts. It touches no database.
//
// A prospect is someone still a rookie: no more than 130 big-league at-bats or 50 innings. He is compared with every minor leaguer since
// 2006: age for his level, his numbers against that league's average, position, playing time and where MLB clubs drafted him. The
// prediction is what players like him went on to be worth in OUR league (src/lib/rankings.ts), busts included, so it is always an average:
// most prospects end up worth nothing and a few end up worth far more.
import { readFileSync, writeFileSync } from "node:fs";
import { threeYears, type Side } from "../src/lib/rankings.ts";
import { actual, age as ageThen, ahead, corr, fit, fitLater, TRAIN_TO, FIRST, innings, LAST, ranks, ROOT, years } from "./outlook.ts";

const DIR = `${ROOT}data/cache/minors/`, read = (n: string) => JSON.parse(readFileSync(`${DIR}${n}.json`, "utf8"));
const LEVELS = [16, 14, 13, 12, 11], ROOKIE = { hit: 130, pit: 50 }, OLDEST = 26;
type Line = { level: number; t: number; pos: string; name: string; r: Record<string, number>; gs: number; sv: number };
const people = read("people") as Record<string, [string | null, string | null]>, drafts = read("drafts") as Record<string, [number, number, number | null]>;
const age = (id: number, y: number) => { const b = people[id]?.[0]; return b ? y + 0.25 - (Number(b.slice(0, 4)) + (Number(b.slice(5, 7)) - 1) / 12) : 99; };
const num = (x: unknown) => Number(x) || 0;
const RATES: Record<Side, string[]> = { hit: ["HR", "SB", "BB", "K", "AVG", "OPS", "RUN", "XBH"], pit: ["K", "BB", "HR", "ERA", "WHIP"] };
const STEADY: Record<string, number> = { HR: 200, SB: 80, BB: 120, K: 80, AVG: 400, OPS: 250, RUN: 300, XBH: 250 }, STEADY_P: Record<string, number> = { K: 100, BB: 150, HR: 500, ERA: 350, WHIP: 300 };

/** year -> side -> player -> his line at each level, each rate against that level's average that year. */
const minors = new Map<number, Record<Side, Map<number, Line[]>>>(), typical = new Map<string, number>();
for (let y = FIRST; y <= LAST; y++) {
  if (y === 2020) continue;
  const both: Record<Side, Map<number, Line[]>> = { hit: new Map(), pit: new Map() };
  for (const side of ["hit", "pit"] as Side[]) for (const [n, level] of LEVELS.entries()) {
    const rows: { id: number; l: Line }[] = [];
    for (const s of read(`${side === "hit" ? "hitting" : "pitching"}-${level}-${y}`)) {
      if (side === "hit" && s.pos === "P") continue;
      const t = side === "hit" ? num(s.PA) : num(s.BF) || innings(s.IP) * 4.3;
      if (!t) continue;
      const r: Record<string, number> = side === "hit" ? { HR: num(s.HR) / t, SB: num(s.SB) / t, BB: num(s.BB) / t, K: num(s.K) / t, AVG: num(s.AVG), OPS: num(s.OPS), RUN: (num(s.R) + num(s.RBI)) / t, XBH: (num(s.D) + num(s.T)) / t } : { K: num(s.K) / t, BB: num(s.BB) / t, HR: num(s.HR) / t, ERA: Math.min(15, num(s.ERA)), WHIP: Math.min(4, num(s.WHIP)) };
      rows.push({ id: s.id, l: { level: n, t, pos: s.pos, name: s.name, r, gs: num(s.GS) / Math.max(1, num(s.G)), sv: num(s.SV) } });
    }
    const all = rows.reduce((a, x) => a + x.l.t, 0), mean = Object.fromEntries(RATES[side].map((c) => [c, rows.reduce((a, x) => a + x.l.r[c] * x.l.t, 0) / all]));
    typical.set(`${side}${n}${y}`, rows.reduce((a, x) => a + Math.min(35, age(x.id, y)) * x.l.t, 0) / all);
    for (const x of rows) { for (const c of RATES[side]) x.l.r[c] -= mean[c]; both[side].set(x.id, [...(both[side].get(x.id) ?? []), x.l]); }
  }
  minors.set(y, both);
}

/** Big-league playing time before year y. */
const before = (side: Side, id: number, y: number) => { let t = 0; for (let k = FIRST; k < y; k++) t += years[side].get(k)?.get(id)?.t ?? 0; return t; };
const seasons = (y: number) => { const out: number[] = []; for (let k = y - 1; k >= FIRST && out.length < 2; k--) if (k !== 2020) out.push(k); return out; };
export type Case = { id: number; side: Side; y: number; name: string; pos: string; level: number; age: number; x: number[] };

/** Everyone who was a prospect going into year y, as numbers the model can compare. */
function cases(side: Side, y: number): Case[] {
  const [a, b] = seasons(y), now = minors.get(a)![side], old = b ? minors.get(b)![side] : new Map<number, Line[]>(), out: Case[] = [];
  for (const id of new Set([...now.keys(), ...old.keys()])) {
    const last = now.get(id) ?? [], prior = old.get(id) ?? [], ripe = age(id, y), lines = [...last.map((l) => ({ l, w: 1, y: a })), ...prior.map((l) => ({ l, w: 0.5, y: b }))];
    if (ripe > OLDEST + 1) continue;
    const t = lines.reduce((s, x) => s + x.l.t * x.w, 0), mlb = before(side, id, y), other = before(side === "hit" ? "pit" : "hit", id, y);
    if (t < 40 || mlb > ROOKIE[side] || (side === "hit" ? other > ROOKIE.pit : other > ROOKIE.hit)) continue;
    const recent = last.length ? last : prior, top = Math.max(...recent.map((l) => l.level)), main = [...recent].sort((p, q) => q.t - p.t)[0], steady = side === "hit" ? STEADY : STEADY_P;
    const avg = (f: (x: (typeof lines)[0]) => number) => lines.reduce((s, x) => s + f(x) * x.l.t * x.w, 0) / t;
    const pick = drafts[id], known = pick && pick[0] < y, sum = (l: Line[]) => l.reduce((s, x) => s + x.t, 0);
    out.push({ id, side, y, name: main.name, pos: main.pos, level: LEVELS[top], age: ripe, x: [
      ripe, top, avg((x) => x.l.level), avg((x) => age(id, x.y) + 0.0 - typical.get(`${side}${x.l.level}${x.y}`)!), sum(last), sum(prior), mlb,
      known ? Math.log(pick[1]) : 8, known ? y - pick[0] : -1,
      ...RATES[side].map((c) => (avg((x) => x.l.r[c]) * t) / (t + steady[c])),
      ...(side === "hit" ? [Number(main.pos === "C"), Number(["SS", "2B", "3B"].includes(main.pos)), Number(main.pos === "SS"), Number(["CF", "OF", "LF", "RF"].includes(main.pos)), Number(["1B", "DH"].includes(main.pos))] : [avg((x) => x.l.gs), avg((x) => x.l.sv)]),
    ] });
  }
  return out;
}

const worth = new Map<number, Map<number, number>>();
for (let y = FIRST + 2; y <= LAST; y++) worth.set(y, new Map(actual(y).map((r) => [r.id, Math.max(0, r.value)])));
/** What he was worth in our league over `n` seasons from year y. */
const became = (id: number, y: number, n: number) => { let s = 0; for (let k = y; k < y + n; k++) s += worth.get(k)?.get(id) ?? 0; return s; };

// ---------- the model: many small decision trees, each correcting the ones before (gradient boosting) ----------
type Node = { f: number; at: number; lo: Node; hi: Node } | { v: number };
type Model = { base: number; trees: Node[] };
const leaf = (t: Node, x: number[]) => { while ("f" in t) t = x[t.f] < t.at ? t.lo : t.hi; return t.v; };
const BINS = 40, SET = { trees: 400, rate: 0.02, depth: 4, leaf: 30, share: 0.5 };
/** The same "random" numbers every run, so the file never changes by luck. */
function dice(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function grow(X: number[][], Y: Float64Array): Model {
  const n = X.length, m = X[0].length, cuts = X[0].map((_, f) => { const v = X.map((x) => x[f]).sort((a, b) => a - b); return [...new Set(Array.from({ length: BINS - 1 }, (_, i) => v[Math.floor(((i + 1) * n) / BINS)]))]; });
  const bin = cuts.map((c, f) => Uint8Array.from(X, (x) => { let i = 0; while (i < c.length && x[f] >= c[i]) i++; return i; }));
  const base = Y.reduce((a, b) => a + b, 0) / n, left = Y.map((v) => v - base), trees: Node[] = [], roll = dice(7);
  let use: boolean[] = [];
  const split = (rows: Int32Array, depth: number): Node => {
    let sum = 0; for (const i of rows) sum += left[i];
    let best = 1e-9, bf = -1, bc = 0;
    if (depth < SET.depth && rows.length >= 2 * SET.leaf) for (let f = 0; f < m; f++) {
      if (!use[f]) continue;
      const s = new Float64Array(BINS + 1), k = new Int32Array(BINS + 1), b = bin[f];
      for (const i of rows) { s[b[i]] += left[i]; k[b[i]]++; }
      for (let c = 0, ls = 0, lk = 0; c < cuts[f].length; c++) { ls += s[c]; lk += k[c]; const rk = rows.length - lk; if (lk < SET.leaf || rk < SET.leaf) continue; const gain = (ls * ls) / lk + ((sum - ls) ** 2) / rk - (sum * sum) / rows.length; if (gain > best) { best = gain; bf = f; bc = c; } }
    }
    if (bf < 0) return { v: (SET.rate * sum) / (rows.length + 20) };
    return { f: bf, at: cuts[bf][bc], lo: split(rows.filter((i) => bin[bf][i] <= bc), depth + 1), hi: split(rows.filter((i) => bin[bf][i] > bc), depth + 1) };
  };
  // Each tree sees part of the players and part of the facts about them, so no single lucky case decides much.
  const everyone = Int32Array.from({ length: n }, (_, i) => i);
  for (let k = 0; k < SET.trees; k++) {
    use = X[0].map(() => SET.share === 1 || roll() < SET.share);
    const tree = split(SET.share === 1 ? everyone : everyone.filter(() => roll() < SET.share), 0);
    trees.push(tree);
    for (let i = 0; i < n; i++) left[i] -= leaf(tree, X[i]);
  }
  return { base, trees };
}
const guess = (m: Model, x: number[]) => Math.max(0, m.trees.reduce((v, t) => v + leaf(t, x), m.base));
const learn = (side: Side, from: number, to: number, n: number) => { const all: Case[] = []; for (let y = from; y <= to; y++) all.push(...cases(side, y)); return grow(all.map((c) => c.x), Float64Array.from(all, (c) => became(c.id, c.y, n))); };

if (process.argv.includes("--tune")) { // settings are chosen on 2012-2015 with a model that saw nothing after 2011, never on the test years
  const n = 3, m = { hit: learn("hit", FIRST + 2, 2009, n), pit: learn("pit", FIRST + 2, 2009, n) }, o: number[] = [];
  let e = 0, c50 = 0;
  for (const y of [2012, 2013, 2014, 2015]) {
    const all = (["hit", "pit"] as Side[]).flatMap((s) => cases(s, y)), v = all.map((c) => guess(m[c.side], c.x)), real = all.map((c) => became(c.id, y, n)), top = v.map((_, i) => i).sort((a, b) => v[b] - v[a]);
    o.push(corr(ranks(top.slice(0, 200).map((i) => v[i])), ranks(top.slice(0, 200).map((i) => real[i])))); c50 += top.slice(0, 50).reduce((a, i) => a + real[i], 0); e += v.reduce((a, x, i) => a + (x - real[i]) ** 2, 0) / v.length;
  }
  console.log(JSON.stringify(SET), "error", (e / 4).toFixed(4), "top 50", (c50 / 4).toFixed(1), "order", (o.reduce((a, b) => a + b) / 4).toFixed(3));
} else if (process.argv.includes("--both")) { // rookies with a little big-league time: is this model or the big-league forecast nearer the mark?
  const fits = fit(FIRST + 3, TRAIN_TO), later = fitLater(FIRST + 4, TRAIN_TO, fits);
  for (const n of [1, 3]) {
    const m = { hit: learn("hit", FIRST + 2, TRAIN_TO + 1 - n, n), pit: learn("pit", FIRST + 2, TRAIN_TO + 1 - n, n) };
    for (const [from, to] of [[1, 60], [60, 131], [1, 131]]) {
      const here: number[] = [], there: number[] = [], real: number[] = [];
      for (const y of [2021, 2022, 2023, 2024]) { const big = ahead(y, fits); for (const c of (["hit", "pit"] as Side[]).flatMap((s) => cases(s, y))) { const v = big.get(c.id), t = c.side === "hit" ? c.x[6] : c.x[6] * 2.6; if (v === undefined || t < from || t >= to) continue; here.push(guess(m[c.side], c.x)); there.push(n === 1 ? Math.max(0, v) : threeYears(v, ageThen(c.id, y), later)); real.push(became(c.id, y, n)); } }
      const avg = (a: number[]) => (a.reduce((x, b) => x + b, 0) / a.length).toFixed(2), miss = (a: number[]) => Math.sqrt(a.reduce((x, b, i) => x + (b - real[i]) ** 2, 0) / a.length).toFixed(2);
      console.log(`${n} season(s), at-bats ${from}-${to}: ${real.length} players, really worth ${avg(real)}. Prospect model ${avg(here)}, order ${corr(ranks(here), ranks(real)).toFixed(3)}, miss ${miss(here)}. Big-league forecast ${avg(there)}, order ${corr(ranks(there), ranks(real)).toFixed(3)}, miss ${miss(there)}`);
    }
  }
} else if (process.argv.includes("--test")) {
  for (const [n, train, tests] of [[3, 2016, [2019, 2021, 2022, 2023, 2024]], [5, 2013, [2018, 2019, 2021, 2022]]] as [number, number, number[]][]) {
    const m = { hit: learn("hit", FIRST + 2, train, n), pit: learn("pit", FIRST + 2, train, n) }, total: Record<string, number[]> = {};
    for (const y of tests) {
      const all = (["hit", "pit"] as Side[]).flatMap((s) => cases(s, y)), real = all.map((c) => became(c.id, y, n));
      const ways: Record<string, number[]> = { "our model": all.map((c) => guess(m[c.side], c.x)), "drafted highest by MLB": all.map((c) => -c.x[7] - c.x[0] / 100), "youngest for his level": all.map((c) => c.x[1] - c.x[3] * 0.7), "best numbers for his level": all.map((c) => (c.side === "hit" ? c.x[14] * 6 : -c.x[13] * 1) + c.x[1] * 0.3) };
      const top = (v: number[], k: number) => v.map((_, i) => i).sort((a, b) => v[b] - v[a]).slice(0, k), who = [...new Set(Object.values(ways).flatMap((v) => top(v, 100)))];
      for (const [k, v] of Object.entries(ways)) {
        (total[`${k}: order`] ??= []).push(corr(ranks(who.map((i) => v[i])), ranks(who.map((i) => real[i]))));
        (total[`${k}: top 50 became worth`] ??= []).push(top(v, 50).reduce((a, i) => a + real[i], 0));
      }
      (total["perfect hindsight: top 50"] ??= []).push(top(real, 50).reduce((a, i) => a + real[i], 0));
      (total["our model's top 50, as predicted"] ??= []).push(top(ways["our model"], 50).reduce((a, i) => a + ways["our model"][i], 0));
      console.log(n, y, all.length, top(ways["our model"], 15).map((i) => `${all[i].name} ${ways["our model"][i].toFixed(1)}→${real[i].toFixed(1)}`).join(", "));
    }
    // The hardest exam: the prospects our own managers drafted. Would the model have put them in a better order than the draft did?
    const picks = JSON.parse(readFileSync(`${ROOT}data/draft_values.json`, "utf8")).years as Record<string, Record<string, { id: number; name: string; rookie: boolean }>>, pool = { model: [] as number[], draft: [] as number[], real: [] as number[] };
    let missing = 0;
    for (const y of tests) {
      const by = new Map((["hit", "pit"] as Side[]).flatMap((s) => cases(s, y)).map((c) => [c.id, guess(m[c.side], c.x)])), us = Object.entries(picks[y] ?? {}).filter(([, p]) => p.rookie);
      const rows = us.filter(([, p]) => by.has(p.id)).map(([k, p]) => ({ pick: Number(k), v: by.get(p.id)!, real: became(p.id, y, n) }));
      missing += us.length - rows.length;
      const half = Math.floor(rows.length / 2), first = (f: (r: (typeof rows)[0]) => number) => [...rows].sort((a, b) => f(b) - f(a)).slice(0, half).reduce((a, r) => a + r.real, 0);
      pool.model.push(...ranks(rows.map((r) => r.v))); pool.draft.push(...ranks(rows.map((r) => -r.pick))); pool.real.push(...ranks(rows.map((r) => r.real)));
      console.log(`our ${y} draft: ${rows.length} prospects; better half by the model became worth ${first((r) => r.v).toFixed(0)}, by our draft order ${first((r) => -r.pick).toFixed(0)}, of ${rows.reduce((a, r) => a + r.real, 0).toFixed(0)}`);
    }
    console.log(`our drafts, order: model ${corr(pool.model, pool.real).toFixed(3)}, our managers ${corr(pool.draft, pool.real).toFixed(3)} (${pool.real.length} prospects, ${missing} without enough minor league play)`);
    console.log(`\nOver ${n} seasons, tested on ${tests.join(", ")}`);
    for (const [k, v] of Object.entries(total)) console.log(k.padEnd(44), v.map((x) => x.toFixed(k.includes("order") ? 3 : 0)).join("  "), " avg", (v.reduce((a, b) => a + b) / v.length).toFixed(3));
  }
} else {
  // Each prospect's expected worth next season, over three and over five, from models that learned on every finished stretch.
  const y = LAST + 1, all = (["hit", "pit"] as Side[]).flatMap((s) => {
    const [one, three, five] = [1, 3, 5].map((n) => learn(s, FIRST + 2, LAST + 1 - n, n));
    return cases(s, y).map((c) => ({ c, v: [guess(one, c.x), guess(three, c.x), guess(five, c.x)] }));
  }).sort((a, b) => b.v[2] - a.v[2]);
  const best = new Map<number, (typeof all)[0]>();
  for (const p of all) if (!best.has(p.c.id)) best.set(p.c.id, p); // a two-way prospect counts at his better job
  const out = [...best.values()].map(({ c, v }) => [c.id, ...v.map((x) => Number(x.toFixed(2))), c.level, Number(c.age.toFixed(1)), drafts[c.id]?.[0] ?? 0, drafts[c.id]?.[1] ?? 0]);
  writeFileSync(`${ROOT}data/prospects.json`, JSON.stringify({ year: y, players: out }) + "\n");
  console.log(`${out.length} prospects`);
  all.slice(0, 40).forEach(({ c, v }, k) => console.log(k + 1, c.name, c.pos, c.level, c.age.toFixed(1), v.map((x) => x.toFixed(1)).join(" / ")));
}
