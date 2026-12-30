// Forecasts next season for every big leaguer, writing data/outlook.json for the Rankings page.
//
//   node scripts/outlook.ts          # writes the file
//   node scripts/outlook.ts --test   # how well the same method would have called 2022-2026, against simpler ways
//
// Run it once a year when the season is over, after scripts/draft_values.py has saved that year's MLB stats. It touches no database.
//
// How a forecast is made: a player's last few seasons are averaged, recent ones counting more, then pulled toward the average player.
// The less he has played, and the luckier the stat (wins, batting average), the harder the pull. Playing time is forecast from the last
// two years and his age. How hard to pull each stat was settled on the seasons up to 2019 only, so the test years are a fair test.
import { readFileSync, writeFileSync } from "node:fs";
import { laterInputs, rate, SIDES, threeYears, type Entry, type Line, type Side } from "../src/lib/rankings.ts";

export const ROOT = new URL("..", import.meta.url).pathname, FIRST = 2006, LAST = 2026;
export const TRAIN_TO = 2019;
const load = (n: string) => JSON.parse(readFileSync(`${ROOT}data/cache/mlb_seasons/${n}.json`, "utf8"));
export const innings = (s: string) => { const [a, b] = String(s).split("."); return Number(a) + Number(b ?? 0) / 3; };
type Role = "hit" | "SP" | "RP";
type Year = { t: number; role: Role; r: Record<string, number> }; // playing time, then each stat per at-bat or per inning
const born = new Map<number, number>(), played = new Map<number, Map<number, string>>(), names = new Map<number, string>();
export const years: Record<Side, Map<number, Map<number, Year>>> = { hit: new Map(), pit: new Map() }; // year -> player -> line
const RATE = new Set(["AVG", "OPS", "ERA", "WHIP"]);

for (let y = FIRST; y <= LAST; y++) {
  for (const side of ["hit", "pit"] as Side[]) {
    const m = new Map<number, Year & { g: number }>();
    for (const { player, position, stat: s } of load(`${side === "hit" ? "hitting" : "pitching"}-${y}`)) {
      if ((m.get(player.id)?.g ?? -1) >= s.gamesPlayed) continue; // traded players also have a combined line, the one with most games
      const t = side === "hit" ? s.atBats : innings(s.inningsPitched);
      if (!t) continue;
      const l: Record<string, number> = side === "hit"
        ? { R: s.runs, HR: s.homeRuns, RBI: s.rbi, SB: s.stolenBases, AVG: Number(s.avg) || 0, OPS: Number(s.ops) || 0 }
        : { W: s.wins, L: s.losses, SV: s.saves, K: s.strikeOuts, ERA: Number(s.era) || 0, WHIP: Number(s.whip) || 0 };
      const p = position.abbreviation;
      names.set(player.id, player.fullName);
      if (side === "hit" && p !== "P") played.set(player.id, (played.get(player.id) ?? new Map()).set(y, ["LF", "CF", "RF"].includes(p) ? "OF" : p === "DH" ? "UT" : p));
      m.set(player.id, { g: s.gamesPlayed, t, role: side === "hit" ? "hit" : s.gamesStarted * 3 > s.gamesPlayed ? "SP" : "RP", r: Object.fromEntries(Object.entries(l).map(([k, v]) => [k, RATE.has(k) ? v : v / t])) });
    }
    if (side === "hit") for (const [id] of m) if (!played.has(id)) m.delete(id); // pitchers who batted before the DH
    years[side].set(y, m);
  }
  if (y === 2007 || y >= 2013) for (const p of load(`players-1-${y}`)) if (p.birthDate) born.set(p.id, Number(p.birthDate.slice(0, 4)) + (Number(p.birthDate.slice(5, 7)) - 1) / 12);
}
/** His position in year y, or the last one before it: a test must not know where he moved later. */
const posIn = (id: number, y: number) => { const m = played.get(id)!; for (let k = y; k >= FIRST; k--) if (m.has(k)) return m.get(k)!; return "UT"; };
export const age = (id: number, y: number) => Math.max(20, Math.min(42, y + 0.5 - (born.get(id) ?? y - 28.5)));
const GAMES: Record<number, number> = { 2020: 60 }, stretch = (y: number) => 162 / (GAMES[y] ?? 162);

/** Average rate of a role's regulars in a year, by playing time. */
const means = new Map<string, Record<string, number>>();
function mean(role: Role, y: number) {
  const key = role + y, old = means.get(key);
  if (old) return old;
  const all = [...years[role === "hit" ? "hit" : "pit"].get(y)!.values()].filter((l) => l.role === role), t = all.reduce((a, l) => a + l.t, 0);
  const out = Object.fromEntries(SIDES[role === "hit" ? "hit" : "pit"].map((c) => [c, all.reduce((a, l) => a + l.r[c] * l.t, 0) / t]));
  means.set(key, out);
  return out;
}

type Fit = { fade: number; pull: number; age: number };
type Fits = Record<Role, { stats: Record<string, Fit>; time: number[] }>;
const past = (side: Side, id: number, y: number) => [1, 2, 3].map((k) => (y - k >= FIRST ? years[side].get(y - k)!.get(id) : undefined));

/** One stat's forecast rate for year y, and how much playing time stands behind it. */
function forecast(c: string, f: Fit, role: Role, seen: (Year | undefined)[], y: number, old: number) {
  const base = mean(role, y - 1)[c];
  let n = f.pull, v = f.pull * base;
  seen.forEach((l, k) => { if (l) { const w = l.t * f.fade ** (k + 1), own = l.r[c] - mean(l.role, y - 1 - k)[c]; n += w; v += w * (base + own); } });
  return { v: Math.max(0, (v / n) * (1 + f.age * (old - 28))), n };
}
const inputs = (seen: (Year | undefined)[], y: number, old: number) => {
  const [a, b] = seen.map((l, k) => (l ? l.t * stretch(y - 1 - k) : 0));
  return [1, a, b, old - 28, Math.max(0, old - 33), Number(a > 0 && b === 0 && old < 26)];
};
/** Ordinary least squares, by elimination. */
function solve(X: number[][], Y: number[]) {
  const n = X[0].length, A = X[0].map((_, i) => [...X[0].map((_, j) => X.reduce((s, x) => s + x[i] * x[j], i === j ? 1e-6 : 0)), X.reduce((s, x, k) => s + x[i] * Y[k], 0)]);
  for (let i = 0; i < n; i++) {
    const p = A.slice(i).reduce((b, _, k) => (Math.abs(A[i + k][i]) > Math.abs(A[b][i]) ? i + k : b), i);
    [A[i], A[p]] = [A[p], A[i]];
    for (let j = 0; j < n; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}
const roleOf = (seen: (Year | undefined)[]) => seen.find(Boolean)?.role;
const known = (side: Side, y: number) => new Set([1, 2].flatMap((k) => (y - k >= FIRST ? [...years[side].get(y - k)!.keys()] : [])));

export function fit(from: number, to: number): Fits {
  const out = {} as Fits;
  for (const role of ["hit", "SP", "RP"] as Role[]) {
    const side: Side = role === "hit" ? "hit" : "pit", rows: { seen: (Year | undefined)[]; y: number; old: number; next?: Year }[] = [];
    for (let y = from; y <= to; y++) for (const id of known(side, y)) { const seen = past(side, id, y); if (roleOf(seen) === role) rows.push({ seen, y, old: age(id, y), next: years[side].get(y)!.get(id) }); }
    const stats: Record<string, Fit> = {}, good = rows.filter((r) => r.next && r.next.role === role), full = role === "hit" ? 500 : role === "SP" ? 160 : 60;
    for (const c of SIDES[side]) {
      let best = Infinity;
      for (const fade of [0.5, 0.65, 0.8, 0.95]) for (const pull of [0.1, 0.25, 0.5, 1, 1.75, 3, 5, 8]) for (const a of [-0.03, -0.02, -0.01, -0.005, 0, 0.005, 0.01, 0.02]) {
        const f = { fade, pull: pull * full, age: a };
        let e = 0;
        // Compared with that year's own average, so a league-wide change (the 2023 stolen-base rules) isn't blamed on the method.
        for (const r of good) { const shift = mean(role, r.y)[c] / mean(role, r.y - 1)[c]; e += r.next!.t * (forecast(c, f, role, r.seen, r.y, r.old).v * shift - r.next!.r[c]) ** 2; }
        if (e < best) { best = e; stats[c] = f; }
      }
    }
    out[role] = { stats, time: solve(rows.map((r) => inputs(r.seen, r.y, r.old)), rows.map((r) => (r.next?.t ?? 0) * stretch(r.y))) };
  }
  return out;
}

type Cast = { id: number; side: Side; role: Role; t: number; r: Record<string, number>; n: Record<string, number> };
function cast(side: Side, y: number, fits: Fits): Cast[] {
  return [...known(side, y)].map((id) => {
    const seen = past(side, id, y), role = roleOf(seen)!, f = fits[role], old = age(id, y);
    const each = SIDES[side].map((c) => [c, forecast(c, f.stats[c], role, seen, y, old)] as const);
    return { id, side, role, t: Math.max(0, inputs(seen, y, old).reduce((a, x, i) => a + x * f.time[i], 0)), r: Object.fromEntries(each.map(([c, e]) => [c, e.v])), n: Object.fromEntries(each.map(([c, e]) => [c, e.n])) };
  });
}
const full = (side: Side, t: number, r: Record<string, number>): Line => ({ [side === "hit" ? "AB" : "IP"]: t, ...Object.fromEntries(SIDES[side].map((c) => [c, RATE.has(c) ? r[c] : r[c] * t])) });
function entries(all: { id: number; side: Side; role: Role; t: number; r: Record<string, number> }[], y: number): Entry[] {
  const m = new Map<number, Entry>();
  for (const p of all) { const e = m.get(p.id) ?? { id: p.id, pos: [], line: {} }; e.pos.push(p.side === "hit" ? posIn(p.id, y) : p.role); Object.assign(e.line, full(p.side, p.t, p.r)); m.set(p.id, e); }
  return [...m.values()];
}
export const actual = (y: number) => rate(entries((["hit", "pit"] as Side[]).flatMap((side) => [...years[side].get(y)!].map(([id, l]) => ({ id, side, ...l }))), y));

/** Forecast ratings for year y, from the years before it. */
export const ahead = (y: number, fits: Fits) => new Map(rate(entries((["hit", "pit"] as Side[]).flatMap((s) => cast(s, y, fits)), y - 1)).map((r) => [r.id, r.value]));
/** How players of each age and forecast worth did one and two years after the forecast season. */
export function fitLater(from: number, to: number, fits: Fits) {
  return [1, 2].map((k) => {
    const X: number[][] = [], Y: number[] = [];
    for (let y = from; y + k <= to; y++) { if (y + k === 2020) continue; const then = new Map(actual(y + k).map((r) => [r.id, r.value])); for (const [id, v] of ahead(y, fits)) { if (v < -3) continue; X.push(laterInputs(v, age(id, y))); Y.push(Math.max(0, then.get(id) ?? 0)); } }
    return solve(X, Y);
  });
}

export function ranks(v: number[]) {
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), r: number[] = [];
  for (let i = 0; i < o.length;) { let j = i; while (j < o.length && v[o[j]] === v[o[i]]) j++; for (let k = i; k < j; k++) r[o[k]] = (i + j) / 2; i = j; }
  return r;
}
export function corr(a: number[], b: number[]) {
  const m = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length, ma = m(a), mb = m(b), d = (x: number[], c: number) => Math.sqrt(x.reduce((s, v) => s + (v - c) ** 2, 0));
  return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / d(a, ma) / d(b, mb);
}
/** The old way (draft_values.py): each stat against the average rostered player, no positions, no forecast. */
function plain(y: number) {
  const out = new Map<number, number>();
  for (const side of ["hit", "pit"] as Side[]) {
    const all = [...years[side].get(y)!].map(([id, l]) => ({ id, l, v: 0 }));
    let pool = [...all].sort((a, b) => b.l.t - a.l.t).slice(0, side === "hit" ? 206 : 154);
    for (let i = 0; i < 6; i++) {
      for (const p of all) p.v = 0;
      for (const c of SIDES[side]) {
        const rated = RATE.has(c) || c === "L", low = ["ERA", "WHIP", "L"].includes(c), t = pool.reduce((a, p) => a + p.l.t, 0), avg = pool.reduce((a, p) => a + p.l.r[c] * p.l.t, 0) / t;
        const x = (p: (typeof all)[0]) => (rated ? (p.l.r[c] - avg) * p.l.t * (low ? -1 : 1) : p.l.r[c] * p.l.t), m = pool.reduce((a, p) => a + x(p), 0) / pool.length, sd = Math.sqrt(pool.reduce((a, p) => a + (x(p) - m) ** 2, 0) / pool.length);
        for (const p of all) p.v += (x(p) - m) / sd;
      }
      pool = [...all].sort((a, b) => b.v - a.v).slice(0, pool.length);
    }
    const floor = pool.at(-1)!.v;
    for (const p of all) out.set(p.id, Math.max(out.get(p.id) ?? -Infinity, p.v - floor));
  }
  return out;
}

if (!(import.meta as { main?: boolean }).main) { /* scripts/prospects.ts only borrows the pieces above */ } else if (process.argv.includes("--test")) {
  const fits = fit(FIRST + 3, TRAIN_TO), total: Record<string, number[]> = {};
  console.log("How close each way of ranking came to what players were then worth (1 = perfect order)\n");
  for (let y = 2022; y <= LAST; y++) {
    const truth = new Map(actual(y).map((r) => [r.id, r.value])), last = new Map(actual(y - 1).map((r) => [r.id, r.value])), old = plain(y - 1);
    const ours = ahead(y, fits);
    // Judged on everyone any of the three would have put on a roster, so none picks its own exam.
    const top = (m: Map<number, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id), who = [...new Set([top(ours, 300), top(last, 300), top(old, 300)].flat())];
    const real = (id: number) => Math.max(0, truth.get(id) ?? 0), row = [["outlook", ours], ["last year, our rating", last], ["last year, plain", old]] as const;
    for (const [name, m] of row) {
      (total[name] ??= []).push(corr(ranks(who.map((id) => m.get(id) ?? -99)), ranks(who.map(real))));
      (total[name + ": top 100 went on to win"] ??= []).push(top(m, 100).reduce((a, id) => a + real(id), 0));
    }
  }
  const later = fitLater(FIRST + 4, TRAIN_TO, fits);
  for (let y = 2021; y + 2 <= LAST; y++) {
    const real = [0, 1, 2].map((k) => new Map(actual(y + k).map((r) => [r.id, r.value]))), last = new Map(actual(y - 1).map((r) => [r.id, r.value])), ours = ahead(y, fits), three = new Map([...ours].map(([id, v]) => [id, threeYears(v, age(id, y), later)]));
    const sum3 = (id: number) => real.reduce((a, m) => a + Math.max(0, m.get(id) ?? 0), 0), top = (m: Map<number, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id), who = [...new Set([top(three, 300), top(ours, 300), top(last, 300)].flat())];
    for (const [name, m] of [["3 years: three-year view", three], ["3 years: next-season outlook", ours], ["3 years: last year, our rating", last]] as const) (total[name] ??= []).push(corr(ranks(who.map((id) => m.get(id) ?? -99)), ranks(who.map(sum3))));
  }
  for (const [k, v] of Object.entries(total)) console.log(k.padEnd(52), v.map((x) => x.toFixed(k.includes("top") ? 0 : 3)).join("  "), "  avg", (v.reduce((a, b) => a + b) / v.length).toFixed(3));
  console.log("\nPulls:", JSON.stringify(fits, (_, v) => (typeof v === "number" ? Number(v.toFixed(3)) : v)));
} else {
  const y = LAST + 1, fits = fit(FIRST + 3, LAST), players: Record<string, object> = {}, short = (o: Record<string, number>, d: number) => Object.values(o).map((v) => Number(v.toFixed(d)));
  for (const side of ["hit", "pit"] as Side[]) for (const c of cast(side, y, fits)) (players[c.id] ??= {} as object as Record<string, unknown>), Object.assign(players[c.id], { [side]: [Math.round(c.t), short(c.r, 4), short(c.n, 0)] });
  const later = fitLater(FIRST + 4, LAST, fits), fresh: Record<string, unknown> = {};
  // Someone with no big-league past starts from what first-year players at his job have usually done.
  for (const role of ["hit", "SP", "RP"] as Role[]) {
    const side: Side = role === "hit" ? "hit" : "pit", first: Year[] = [];
    for (let k = LAST - 4; k <= LAST; k++) for (const [id, l] of years[side].get(k)!) if (l.role === role && !known(side, k).has(id)) first.push(l);
    const t = first.reduce((a, l) => a + l.t, 0);
    fresh[role] = [0, SIDES[side].map((c) => Number((first.reduce((a, l) => a + l.r[c] * l.t, 0) / t).toFixed(4))), SIDES[side].map((c) => Math.round(fits[role].stats[c].pull))];
  }
  for (const id of Object.keys(players)) Object.assign(players[id], { age: Number(age(Number(id), y).toFixed(1)) });
  writeFileSync(`${ROOT}data/outlook.json`, JSON.stringify({ year: y, later: later.map((b) => b.map((x) => Number(x.toFixed(4)))), fresh, players }) + "\n");
  const list = rate(entries((["hit", "pit"] as Side[]).flatMap((s) => cast(s, y, fits)), LAST));
  console.log(`${Object.keys(players).length} players`);
  for (const r of list.slice(0, 60)) console.log(r.rank, names.get(r.id), r.pos + r.posRank, r.value.toFixed(1), Math.floor(age(r.id, y)), "| 3 yrs", threeYears(r.value, age(r.id, y), later).toFixed(1));
}
