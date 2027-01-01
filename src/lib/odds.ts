import type { Matchup } from "./history";

// How the rest of a season, or of a week, is likely to go. Pure functions; tested on every season with weekly results by scripts/odds_check.ts.
//
// Each team's week is measured against the league's that week, category by category: +1 is one standard deviation better than average.
// That makes long and short weeks, and different seasons, comparable. A team's strength is its average, pulled toward zero because a few weeks
// don't prove much (PROOF). To play a week out, each team gets its strength plus a real week's ups and downs, borrowed whole from a past
// team-week, so stats that move together (runs, homers, RBIs) still do.
// What isn't known about a team moves together the same way: a team better than its runs show is usually better than its homers show too. Treating
// those as separate guesses lets them cancel out and makes the odds far too sure. Teams also change during a season (DRIFT).

export const LOWER = new Set(["ERA", "WHIP", "L"]);
const RATES = new Set(["AVG", "OPS", "ERA", "WHIP"]);
/** Weeks of play that count as much as knowing nothing, by category: how much luck there is in a week next to how much teams really differ. */
export const PROOF: Record<string, number> = { R: 1.2, HR: 2.5, RBI: 1.6, SB: 2.6, AVG: 22, OPS: 15.8, W: 4, L: 7.6, SV: 0.5, K: 1.2, ERA: 18.2, WHIP: 16.2 };
/** How far teams really differ, in the same units (a standard deviation). */
export const SPREAD: Record<string, number> = { R: 0.66, HR: 0.52, RBI: 0.6, SB: 0.51, AVG: 0.2, OPS: 0.23, W: 0.43, L: 0.33, SV: 0.8, K: 0.66, ERA: 0.22, WHIP: 0.23 };
/** How much a team changes from what its weeks so far show (trades, injuries, call-ups), as a share of how far teams differ. */
export const DRIFT = 0.3;
export const SPOTS = 4;

/** Repeatable random numbers, so a page doesn't change its mind when nothing has happened. */
export function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) };
}

type TeamWeek = { year: number; week: number; team: number; z: number[] };
const usable = (m: Matchup) => m.stage === "regular" && m.status === "final" && !m.all_play && m.period !== null;

/** Every finished regular-season team-week against its league average. `sd` is what one unit was that week, in the stat's own numbers. */
export function measure(matchups: Matchup[], cats: string[]) {
  const weeks = new Map<string, { year: number; week: number; rows: { team: number; x: number[] }[] }>();
  for (const m of matchups) {
    if (!usable(m)) continue;
    const key = `${m.year}:${m.period}`, w = weeks.get(key) ?? { year: m.year, week: m.period!, rows: [] };
    for (const [team, s] of [[m.home_id, m.home_stats], [m.away_id, m.away_stats]] as const) if (cats.every((k) => Number.isFinite(s?.[k]))) w.rows.push({ team, x: cats.map((k) => s[k]) });
    weeks.set(key, w);
  }
  const list: TeamWeek[] = [], norms: { year: number; week: number; mean: number[]; sd: number[] }[] = [];
  for (const { year, week, rows } of weeks.values()) {
    if (rows.length < 6) continue;
    const mean = cats.map((_, c) => rows.reduce((a, r) => a + r.x[c], 0) / rows.length), sd = cats.map((_, c) => Math.sqrt(rows.reduce((a, r) => a + (r.x[c] - mean[c]) ** 2, 0) / (rows.length - 1)) || 1);
    norms.push({ year, week, mean, sd });
    for (const r of rows) list.push({ year, week, team: r.team, z: r.x.map((x, c) => ((x - mean[c]) / sd[c]) * (LOWER.has(cats[c]) ? -1 : 1)) });
  }
  return { list, norms };
}

/** What a normal seven-day week looks like. Middle values, so the two long weeks a season don't count for much. */
export function normalWeek(norms: ReturnType<typeof measure>["norms"], cats: string[]) {
  const recent = [...norms].sort((a, b) => a.year - b.year || a.week - b.week).slice(-66), mid = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  return { mean: cats.map((_, c) => mid(recent.map((n) => n.mean[c]))), sd: cats.map((_, c) => mid(recent.map((n) => n.sd[c]))) };
}

/** The ups and downs of real weeks: each past team-week less that team's average for the season. */
export function swings(list: TeamWeek[]): number[][] {
  const by = new Map<string, TeamWeek[]>();
  for (const w of list) by.set(`${w.year}:${w.team}`, [...(by.get(`${w.year}:${w.team}`) ?? []), w]);
  return [...by.values()].filter((ws) => ws.length >= 8).flatMap((ws) => { const avg = ws[0].z.map((_, c) => ws.reduce((a, w) => a + w.z[c], 0) / ws.length), grow = Math.sqrt(ws.length / (ws.length - 1)); return ws.map((w) => w.z.map((z, c) => (z - avg[c]) * grow)); });
}

/** How real teams differ from average across the categories: each past team's season, scaled so every category counts the same. */
export function shapes(list: TeamWeek[]): number[][] {
  const by = new Map<string, TeamWeek[]>();
  for (const w of list) by.set(`${w.year}:${w.team}`, [...(by.get(`${w.year}:${w.team}`) ?? []), w]);
  const avg = [...by.values()].filter((ws) => ws.length >= 8).map((ws) => ws[0].z.map((_, c) => ws.reduce((a, w) => a + w.z[c], 0) / ws.length));
  const size = avg[0]?.map((_, c) => Math.sqrt(avg.reduce((a, x) => a + x[c] ** 2, 0) / avg.length) || 1);
  return avg.map((x) => x.map((v, c) => v / size[c]));
}

export type Strength = { mean: number[]; doubt: number[] };
/** How good each team is, from its weeks so far this season, and how unsure that still is. */
export function strengths(list: TeamWeek[], teams: number[], cats: string[], year: number, through: number): Map<number, Strength> {
  return new Map(teams.map((t) => {
    const ws = list.filter((w) => w.year === year && w.team === t && w.week <= through), n = ws.length;
    return [t, { mean: cats.map((k, c) => ws.reduce((a, w) => a + w.z[c], 0) / (n + (PROOF[k] ?? 8))), doubt: cats.map((k) => (SPREAD[k] ?? .3) * Math.sqrt((PROOF[k] ?? 8) / (n + (PROOF[k] ?? 8)) + DRIFT ** 2)) }];
  }));
}

/** This week's score so far and how much is left, for each side: 1 is a whole normal week. */
export type Left = { now: Record<string, number>; hit: number; pit: number };
export type Model = { cats: string[]; swings: number[][]; shapes: number[][]; week: { mean: number[]; sd: number[] } };
/** One guess at how good a team really is: its average, off by a believable amount in a believable direction. */
function guess(m: Model, s: Strength, d: ReturnType<typeof dice>, out: number[] | Float64Array, from = 0) {
  const shape = m.shapes[Math.floor(d.next() * m.shapes.length)], way = d.next() < 0.5 ? -1 : 1;
  for (let c = 0; c < m.cats.length; c++) out[from + c] = s.mean[c] + s.doubt[c] * way * shape[c];
}
const HITS = new Set(["R", "HR", "RBI", "SB", "AVG", "OPS"]);

/** Where a side could finish: what it has, plus what's left played out. Rates blend by playing time, taking a normal week as the measure. */
function finish(m: Model, s: number[], left: Left, played: { hit: number; pit: number }, swing: number[], out: number[]) {
  for (let c = 0; c < m.cats.length; c++) {
    const k = m.cats[c], hit = HITS.has(k), r = hit ? left.hit : left.pit, sign = LOWER.has(k) ? -1 : 1, now = left.now[k];
    const rest = (n: number) => m.week.mean[c] * n + sign * m.week.sd[c] * (s[c] * n + swing[c] * Math.sqrt(n));
    if (RATES.has(k)) {
      const p = hit ? played.hit : played.pit;
      // Over a short stretch a rate swings more, by the square root of how short.
      out[c] = r <= 0 ? now : now === undefined || p <= 0 ? rest(1) : (now * p + r * m.week.mean[c] + sign * m.week.sd[c] * (s[c] * r + swing[c] * Math.sqrt(r))) / (p + r);
    } else out[c] = (now ?? 0) + (r > 0 ? Math.max(0, Math.round(rest(r))) : 0);
  }
}

export type WeekOdds = { home: number; away: number; tie: number; cats: Record<string, { home: number; away: number }>; margins: number[] };
/** Plays the rest of one matchup out many times. `played` is how much of a normal week each side has behind it. */
export function weekOdds(m: Model, home: Strength, away: Strength, left: { home: Left; away: Left }, played: { home: { hit: number; pit: number }; away: { hit: number; pit: number } }, runs = 4000, seed = 1): WeekOdds {
  const d = dice(seed), n = m.cats.length, h = new Array(n).fill(0), a = new Array(n).fill(0), hw = new Array(n).fill(0), aw = new Array(n).fill(0), margins: number[] = [];
  let win = 0, lose = 0;
  const vary = (s: Strength) => { const x = new Array<number>(n); guess(m, s, d, x); return x; }, pick = () => m.swings[Math.floor(d.next() * m.swings.length)];
  for (let i = 0; i < runs; i++) {
    finish(m, vary(home), left.home, played.home, pick(), h);
    finish(m, vary(away), left.away, played.away, pick(), a);
    let gap = 0;
    for (let c = 0; c < n; c++) {
      const diff = (h[c] - a[c]) * (LOWER.has(m.cats[c]) ? -1 : 1);
      if (diff > 1e-9) { gap++; hw[c]++; } else if (diff < -1e-9) { gap--; aw[c]++; }
    }
    margins.push(gap);
    if (gap > 0) win++; else if (gap < 0) lose++;
  }
  return { home: win / runs, away: lose / runs, tie: 1 - (win + lose) / runs, cats: Object.fromEntries(m.cats.map((k, c) => [k, { home: hw[c] / runs, away: aw[c] / runs }])), margins };
}

export type SeasonOdds = Map<number, { in: number; first: number; title: number; places: number[] }>;
export type Swing = { id: number; home: number; away: number; matters: number; homeWin: number; homeLose: number; awayWin: number; awayLose: number };
/**
 * Plays the rest of the season out many times. `games` are the year's regular-season games; those final by `through` count as they finished.
 * `live` holds likely margins for games already under way, and `bracket` the playoff games already set or decided.
 */
export function seasonOdds(m: Model, strong: Map<number, Strength>, games: Matchup[], through: number, o: { runs?: number; seed?: number; live?: Map<number, number[]>; bracket?: Matchup[] } = {}): { odds: SeasonOdds; swings: Swing[] } {
  const teams = [...strong.keys()], at = new Map(teams.map((t, i) => [t, i])), N = teams.length, C = m.cats.length, runs = o.runs ?? 4000, d = dice(o.seed ?? 7);
  const regular = games.filter((g) => g.stage === "regular" && g.period !== null), done = regular.filter((g) => g.status === "final" && g.period! <= through), rest = regular.filter((g) => !(g.status === "final" && g.period! <= through));
  const base = new Float64Array(N), wins = new Float64Array(N), met = new Float64Array(N * N);
  for (const g of done) { const h = at.get(g.home_id)!, a = at.get(g.away_id)!, x = g.home_w - g.home_l; base[h] += x; base[a] -= x; met[h * N + a] += x; met[a * N + h] -= x; wins[h] += g.home_w; wins[a] += g.home_l; }
  const next = Math.min(...rest.map((g) => g.period!)), key = rest.filter((g) => g.period === next), tally = key.map(() => ({ n: [0, 0], home: [0, 0], away: [0, 0] }));
  // A tie in a counting stat is when the two would round to the same number.
  const same = m.cats.map((k, c) => (RATES.has(k) ? 0 : 0.5 / m.week.sd[c]));
  const mu = new Float64Array(N * C), net = new Float64Array(N), vs = new Float64Array(N * N), out = teams.map(() => ({ in: 0, first: 0, title: 0, places: new Array(N).fill(0) as number[] }));
  const play = (h: number, a: number) => {
    const x = m.swings[Math.floor(d.next() * m.swings.length)], y = m.swings[Math.floor(d.next() * m.swings.length)];
    let gap = 0;
    for (let c = 0; c < C; c++) { const diff = mu[h * C + c] + x[c] - mu[a * C + c] - y[c]; if (diff > same[c]) gap++; else if (diff < -same[c]) gap--; }
    return gap;
  };
  const semis = (o.bracket ?? []).filter((g) => g.stage === "semifinal"), final = (o.bracket ?? []).find((g) => g.stage === "final");
  const settle = (g: Matchup | undefined, high: number, low: number) => {
    if (g?.status === "final" && g.winner_id !== null) return at.get(g.winner_id)!;
    const seen = g && o.live?.get(g.id), x = seen ? seen[Math.floor(d.next() * seen.length)] * (g.home_id === teams[high] ? 1 : -1) : play(high, low);
    return x >= 0 ? high : low; // the higher seed wins a tie
  };
  for (let r = 0; r < runs; r++) {
    for (let i = 0; i < N; i++) guess(m, strong.get(teams[i])!, d, mu, i * C);
    net.set(base); vs.set(met);
    const gaps = rest.map((g) => {
      const h = at.get(g.home_id)!, a = at.get(g.away_id)!, seen = o.live?.get(g.id), x = seen ? seen[Math.floor(d.next() * seen.length)] : play(h, a);
      net[h] += x; net[a] -= x; vs[h * N + a] += x; vs[a * N + h] -= x;
      return x;
    });
    const inside = (i: number) => { let x = 0; for (let j = 0; j < N; j++) if (j !== i && net[j] === net[i]) x += vs[i * N + j]; return x; };
    const order = teams.map((_, i) => i).sort((a, b) => net[b] - net[a] || inside(b) - inside(a) || wins[b] - wins[a] || a - b);
    order.forEach((t, p) => { out[t].places[p]++; if (p < SPOTS) out[t].in++; });
    out[order[0]].first++;
    const seed = (t: number) => order.indexOf(t), pair = (hi: number, lo: number) => { const g = semis.find((x) => [x.home_id, x.away_id].includes(teams[order[hi]]) && [x.home_id, x.away_id].includes(teams[order[lo]])); return settle(g, order[hi], order[lo]); };
    const [p, q] = [pair(0, 3), pair(1, 2)].sort((a, b) => seed(a) - seed(b));
    out[settle(final, p, q)].title++;
    key.forEach((g, i) => { const x = gaps[rest.indexOf(g)]; if (!x) return; const w = x > 0 ? 0 : 1, t = tally[i]; t.n[w]++; if (seed(at.get(g.home_id)!) < SPOTS) t.home[w]++; if (seed(at.get(g.away_id)!) < SPOTS) t.away[w]++; });
  }
  return {
    odds: new Map(teams.map((t, i) => [t, { in: out[i].in / runs, first: out[i].first / runs, title: out[i].title / runs, places: out[i].places.map((x) => x / runs) }])),
    swings: key.map((g, i) => {
      const t = tally[i], p = (x: number, n: number) => (n ? x / n : 0), hw = p(t.home[0], t.n[0]), hl = p(t.home[1], t.n[1]), aw = p(t.away[1], t.n[1]), al = p(t.away[0], t.n[0]);
      return { id: g.id, home: g.home_id, away: g.away_id, homeWin: hw, homeLose: hl, awayWin: aw, awayLose: al, matters: Math.abs(hw - hl) + Math.abs(aw - al) };
    }).sort((a, b) => b.matters - a.matters),
  };
}
