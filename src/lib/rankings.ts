// How good a player is for THIS league. Pure functions, shared by the site and scripts/outlook.ts.
//
// A week here is twelve separate contests, so a stat is worth what it does to our chance of winning its category. GAP is how far apart
// two of our teams usually finish in a week (every regular 7-day matchup of 2023-2026); a stat that closes more of that gap wins more
// weeks. Summed over a season that gives "category wins". A player's rating is how many more of them he brings than the players
// nobody owns at his position, which is where position value comes from.

export type Line = Partial<Record<"AB" | "R" | "HR" | "RBI" | "SB" | "AVG" | "OPS" | "IP" | "W" | "L" | "SV" | "K" | "ERA" | "WHIP", number>>;
export type Side = "hit" | "pit";
export type Entry = { id: number; pos: string[]; line: Line };
export type Rating = { id: number; value: number; cats: Record<string, number>; pos: string; share: number; rank: number; posRank: number };

export const SIDES: Record<Side, readonly string[]> = { hit: ["R", "HR", "RBI", "SB", "AVG", "OPS"], pit: ["W", "L", "SV", "K", "ERA", "WHIP"] };
const GAP: Record<string, number> = { R: 11.97, HR: 5.35, RBI: 12.64, SB: 4.39, AVG: 0.0398, OPS: 0.1179, W: 2.445, L: 2.491, SV: 3.578, K: 21.9, ERA: 1.819, WHIP: 0.297 };
/** What one of our teams totals in a week (2026 average): a player moves the team's average only by his share of it. */
const TEAM = { AB: 267, IP: 49.5 };
/** Big leaguers our teams carry (2026), and the fewest at each position. */
const CARRIED: Record<Side, number> = { hit: 206, pit: 154 }, FEWEST: Record<string, number> = { C: 17, "1B": 12, "2B": 12, "3B": 12, SS: 12, OF: 48, SP: 24, RP: 24 };
const SPOTS: Record<Side, string[]> = { hit: ["C", "1B", "2B", "3B", "SS", "OF"], pit: ["SP", "RP"] };
/** How far down a position's playing-time list a regular still is; catchers rest more, so a full season is shorter for them. */
const REGULARS: Record<string, number> = { C: 15, "1B": 15, "2B": 15, "3B": 15, SS: 15, OF: 45, UT: 100, SP: 40, RP: 60 };
const WIRE = 6; // the unowned players averaged at each position
const REGULAR = 0.4; // of a full season
const PEAK = 0.3989; // how steeply the chance of winning moves when two teams are even (normal curve)
const time = (s: Side, l: Line) => (s === "hit" ? l.AB : l.IP) ?? 0;

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** Category wins a line is worth, category by category. Averages count against `avg`, by playing time. */
function worth(side: Side, l: Line, avg: Record<string, number>): Record<string, number> {
  const share = time(side, l) / (side === "hit" ? TEAM.AB : TEAM.IP), out: Record<string, number> = {};
  for (const c of SIDES[side]) {
    const v = l[c as keyof Line] ?? 0;
    const gain = c === "AVG" || c === "OPS" ? (v - avg[c]) * share : c === "ERA" || c === "WHIP" ? (avg[c] - v) * share : c === "L" ? -v : v;
    out[c] = (gain * PEAK) / GAP[c];
  }
  return out;
}

function rateSide(side: Side, all: Entry[]) {
  const players = all.filter((p) => time(side, p.line) > 0), spots = SPOTS[side];
  const at = (p: Entry) => { const has = spots.filter((s) => p.pos.includes(s)); return has.length ? has : side === "hit" ? ["UT"] : ["SP"]; };
  // Full-time for the season so far: an injured player is only measured against a pickup for the time he played.
  const full = (role: string) => {
    const t = players.filter((p) => role === "UT" || at(p).includes(role)).map((p) => time(side, p.line)).sort((a, b) => b - a);
    return t[Math.min(t.length - 1, REGULARS[role])] || 1;
  };
  const fullOf = Object.fromEntries([...spots, "UT"].map((s) => [s, full(s)]));
  let pool = [...players].sort((a, b) => time(side, b.line) - time(side, a.line)).slice(0, CARRIED[side]);
  let rated: { p: Entry; w: Record<string, number>; v: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const t = pool.reduce((a, p) => a + time(side, p.line), 0) || 1, avg: Record<string, number> = {};
    for (const c of side === "hit" ? ["AVG", "OPS"] : ["ERA", "WHIP"]) avg[c] = pool.reduce((a, p) => a + (p.line[c as keyof Line] ?? 0) * time(side, p.line), 0) / t;
    rated = players.map((p) => { const w = worth(side, p.line, avg); return { p, w, v: sum(w) }; }).sort((a, b) => b.v - a.v);
    const need = new Set<Entry>(spots.flatMap((s) => rated.filter((r) => at(r.p).includes(s)).slice(0, FEWEST[s]).map((r) => r.p)));
    for (const r of rated) { if (need.size >= CARRIED[side]) break; need.add(r.p); }
    const same = pool.every((p) => need.has(p));
    pool = [...need];
    if (same) break;
  }
  const owned = new Set(pool), free = rated.filter((r) => !owned.has(r.p));
  const wire: Record<string, Record<string, number>> = {};
  for (const s of [...spots, "UT"]) {
    const best = free.filter((r) => s === "UT" || at(r.p).includes(s)).slice(0, WIRE);
    const played = best.reduce((a, r) => a + Math.min(1, time(side, r.p.line) / fullOf[s]), 0) || 1; // what they'd bring playing full-time
    wire[s] = Object.fromEntries(SIDES[side].map((c) => [c, best.reduce((a, r) => a + r.w[c], 0) / played]));
  }
  return new Map(rated.map(({ p, w }) => {
    // Someone who plays several positions counts where he helps most.
    const options = at(p).map((s) => { const share = Math.min(1, time(side, p.line) / fullOf[s]); const cats = Object.fromEntries(SIDES[side].map((c) => [c, w[c] - share * wire[s][c]])); return { pos: s, cats, value: sum(cats), share }; });
    return [p.id, options.reduce((a, b) => (b.value > a.value ? b : a))];
  }));
}

/** What he should be worth over three seasons: the forecast one, plus two more from `later` (fitted in scripts/outlook.ts on how players of his age and worth held up). */
export const threeYears = (value: number, age: number, later: number[][]) =>
  Math.max(0, value) + later.reduce((a, b) => a + Math.max(0, laterInputs(value, age).reduce((s, x, i) => s + x * b[i], 0)), 0);
export const laterInputs = (value: number, age: number) => { const v = Math.max(0, value), a = age - 28; return [1, v, a, v * a, Math.min(0, value)]; };

/** Every player's rating, best first. A two-way player's hitting and pitching add up when each beats a pickup. */
export function rate(players: Entry[]): Rating[] {
  const hit = rateSide("hit", players), pit = rateSide("pit", players), out: Rating[] = [];
  for (const p of players) {
    const h = hit.get(p.id), k = pit.get(p.id);
    if (!h && !k) continue;
    const best = !k ? h! : !h ? k : h.value > 0 && k.value > 0 ? { pos: h.value > k.value ? h.pos : k.pos, cats: { ...h.cats, ...k.cats }, value: h.value + k.value, share: Math.max(h.share, k.share) } : h.value > k.value ? h : k;
    out.push({ id: p.id, ...best, rank: 0, posRank: 0 });
  }
  return order(out);
}

/** Puts ratings in order and numbers them. Changes the list it's given. */
export function order<T extends Rating>(out: T[]): T[] {
  // Below a pickup's worth, someone who barely plays would come out ahead of a regular just for not playing. Regulars go first.
  const group = (r: Rating) => (r.value > 0 ? 0 : r.share >= REGULAR ? 1 : 2);
  out.sort((a, b) => group(a) - group(b) || b.value - a.value || a.id - b.id);
  const seen: Record<string, number> = {};
  out.forEach((r, i) => { r.rank = i + 1; r.posRank = seen[r.pos] = (seen[r.pos] ?? 0) + 1; });
  return out;
}

/** A player's forecast from data/outlook.json: playing time over a full season, then each stat's rate and how much playing time stands behind it. */
export type Forecast = [time: number, rates: number[], weight: number[]];
const RATES = new Set(["AVG", "OPS", "ERA", "WHIP"]);
const FULL_SEASON = 540; // at-bats of the league's 100th busiest hitter over a whole year

/** How much of the season has been played, going by how often the regulars have batted. */
export const elapsed = (players: { line: Line }[]) => Math.min(1, (players.map((p) => p.line.AB ?? 0).sort((a, b) => b - a)[100] ?? 0) / FULL_SEASON);

/** The forecast with this season's play mixed in, as a full-season line. The more he's played, the more this season decides. */
export function expect(side: Side, f: Forecast | undefined, now: Line, gone: number, settle = 0.1): Line {
  const t = time(side, now), out: Line = {};
  if (!f) return out;
  const say = gone / (gone + settle), pace = gone > 0 ? t / gone : 0, full = f[0] * (1 - say) + pace * say;
  out[side === "hit" ? "AB" : "IP"] = full;
  SIDES[side].forEach((c, i) => {
    const seen = now[c as keyof Line] ?? 0, rate = (f[1][i] * f[2][i] + (RATES.has(c) ? seen * t : seen)) / (f[2][i] + t || 1);
    out[c as keyof Line] = RATES.has(c) ? rate : rate * full;
  });
  return out;
}
