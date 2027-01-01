// Reading Baseball Savant's downloads (baseballsavant.mlb.com). Pure functions; the fetching is in savant-data.ts.

export type Group = "hitting" | "pitching";
type Row = Record<string, string>;

/** One comma-separated download into rows. Throws when it's missing a column we need, so a changed file is noticed and never misread. */
export function readCsv(text: string, need: string[]): Row[] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === ",") { rows.at(-1)!.push(cell); cell = ""; }
    else if (ch === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]); }
    else if (ch !== "\r") cell += ch;
  }
  rows.at(-1)!.push(cell);
  const head = rows[0], lost = need.filter((k) => !head.includes(k));
  if (lost.length) throw new Error(`Savant's file has no ${lost.join(", ")}`);
  return rows.slice(1).filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}

/** What we show: Savant's column, its name in the rankings file, and how to say it. `pct` puts a % after it. */
export type Stat = { key: string; rank: string; label: string; short: string; what: string; pct?: boolean; places: number; unit?: string; low?: boolean };
const PLATE = { k: "k_percent", bb: "bb_percent", whiff: "whiff_percent", chase: "oz_swing_percent", ev: "exit_velocity_avg", hard: "hard_hit_percent", barrel: "barrel_batted_rate" };
export const STATS: Record<Group, Stat[]> = {
  hitting: [
    { key: PLATE.ev, rank: "exit_velocity", label: "Exit velocity", short: "Exit", what: "How hard he hits the ball, on average", places: 1, unit: "mph" },
    { key: PLATE.hard, rank: "hard_hit_percent", label: "Hard-hit rate", short: "Hard", what: "Batted balls at 95 mph or more", pct: true, places: 1 },
    { key: PLATE.barrel, rank: "brl_percent", label: "Barrel rate", short: "Barrel", what: "Batted balls at the speed and angle that turn into homers", pct: true, places: 1 },
    { key: "avg_swing_speed", rank: "bat_speed", label: "Bat speed", short: "Bat", what: "How fast he swings, on average", places: 1, unit: "mph" },
    { key: PLATE.k, rank: "k_percent", label: "Strikeout rate", short: "K%", what: "Trips to the plate that end in a strikeout", pct: true, places: 1, low: true },
    { key: PLATE.bb, rank: "bb_percent", label: "Walk rate", short: "BB%", what: "Trips to the plate that end in a walk", pct: true, places: 1 },
    { key: PLATE.whiff, rank: "whiff_percent", label: "Whiff rate", short: "Whiff", what: "Swings that miss", pct: true, places: 1, low: true },
    { key: PLATE.chase, rank: "chase_percent", label: "Chase rate", short: "Chase", what: "Swings at pitches outside the zone", pct: true, places: 1, low: true },
    { key: "sprint_speed", rank: "sprint_speed", label: "Sprint speed", short: "Speed", what: "His top running speed", places: 1, unit: "ft/s" },
  ],
  pitching: [
    { key: "fastball_avg_speed", rank: "fb_velocity", label: "Fastball speed", short: "Fastball", what: "Average of his fastballs", places: 1, unit: "mph" },
    { key: PLATE.k, rank: "k_percent", label: "Strikeout rate", short: "K%", what: "Batters he strikes out", pct: true, places: 1 },
    { key: PLATE.bb, rank: "bb_percent", label: "Walk rate", short: "BB%", what: "Batters he walks", pct: true, places: 1, low: true },
    { key: PLATE.whiff, rank: "whiff_percent", label: "Whiff rate", short: "Whiff", what: "Swings against him that miss", pct: true, places: 1 },
    { key: PLATE.chase, rank: "chase_percent", label: "Chase rate", short: "Chase", what: "Swings he gets outside the zone", pct: true, places: 1 },
    { key: PLATE.ev, rank: "exit_velocity", label: "Exit velocity", short: "Exit", what: "How hard he gets hit, on average", places: 1, unit: "mph", low: true },
    { key: PLATE.hard, rank: "hard_hit_percent", label: "Hard-hit rate", short: "Hard", what: "Batted balls against him at 95 mph or more", pct: true, places: 1, low: true },
    { key: PLATE.barrel, rank: "brl_percent", label: "Barrel rate", short: "Barrel", what: "Batted balls against him at homer speed and angle", pct: true, places: 1, low: true },
  ],
};
/** Columns to ask for beside STATS: what happened, and what Savant expected from the same contact. */
export const EXTRA: Record<Group, string[]> = { hitting: ["pa", "batting_avg", "on_base_plus_slg", "xba", "xobp", "xslg"], pitching: ["pa", "p_era", "xera", "batting_avg", "xba"] };

/** `n` is trips to the plate, or batters faced. `real` and `fair` are what happened and what Savant expected, in our categories where it has them. */
export type Savant = { id: number; n: number; stats: Record<string, number>; ranks: Record<string, number>; real: Record<string, number>; fair: Record<string, number> };
/** The number luck is judged by. */
export const MAIN: Record<Group, string> = { hitting: "OPS", pitching: "ERA" };

const num = (s: string | undefined) => { const v = s ? Number(s) : NaN; return Number.isFinite(v) ? v : undefined; };
const keep = (o: Record<string, number | undefined>) => Object.fromEntries(Object.entries(o).filter((e): e is [string, number] => e[1] !== undefined));

/** One season of one side of the ball: his numbers from the first file, and where they rank (100 is best) from the second. */
export function shape(g: Group, numbers: string, rankings: string): Map<number, Savant> {
  const ranks = new Map(readCsv(rankings, ["player_id", ...STATS[g].map((s) => s.rank)]).map((r) => [Number(r.player_id), r]));
  return new Map(readCsv(numbers, ["player_id", ...EXTRA[g], ...STATS[g].map((s) => s.key)]).map((r) => {
    const id = Number(r.player_id), at = ranks.get(id), on = num(r.xobp), slug = num(r.xslg);
    return [id, {
      id, n: num(r.pa) ?? 0,
      stats: keep(Object.fromEntries(STATS[g].map((s) => [s.key, num(r[s.key])]))),
      ranks: keep(Object.fromEntries(STATS[g].map((s) => [s.key, num(at?.[s.rank])]))),
      real: keep(g === "hitting" ? { AVG: num(r.batting_avg), OPS: num(r.on_base_plus_slg) } : { ERA: num(r.p_era), AVG: num(r.batting_avg) }),
      fair: keep(g === "hitting" ? { AVG: num(r.xba), OPS: on === undefined || slug === undefined ? undefined : on + slug } : { ERA: num(r.xera), AVG: num(r.xba) }),
    }];
  }));
}

/** How much better his numbers should have been: above zero is unlucky, below is lucky. */
export function owed(g: Group, s: Savant): number | undefined {
  const real = s.real[MAIN[g]], fair = s.fair[MAIN[g]];
  return real === undefined || fair === undefined ? undefined : g === "hitting" ? fair - real : real - fair;
}
/** Gaps smaller than this are noise, and the page says the numbers match. */
export const CLOSE: Record<Group, number> = { hitting: 0.02, pitching: 0.25 };

/** Gaps this big earn the word lucky or unlucky on a player's card. */
const FAR: Record<Group, number> = { hitting: 0.04, pitching: 0.5 };
/** One line for a player's card: "Unlucky: expected OPS .924". Nothing for someone who's barely played. `old` is the year, when it isn't the season the card shows. */
export function inWords(g: Group, s: Savant | undefined, least: number, old?: number): string | undefined {
  const gap = s && owed(g, s);
  if (!s || gap === undefined || s.n < least) return undefined;
  const what = `xpected ${old ? `${old} ` : ""}${MAIN[g]} ${fmtReal(MAIN[g], s.fair[MAIN[g]])}`;
  return Math.abs(gap) < FAR[g] ? `E${what}` : `${gap > 0 ? "Unlucky" : "Lucky"}: e${what}`;
}

/** Enough play to be compared with everyone: a fifth of what the busiest player has had. Grows through the season by itself. */
export const enough = (all: Iterable<Savant>) => Math.ceil(Math.max(0, ...[...all].map((s) => s.n)) / 5);

export type Pitch = { name: string; share: number; speed?: number; avg?: number; fair?: number; whiff?: number };
const SPEED: Record<string, string> = { FF: "ff", SI: "si", FC: "fc", SL: "sl", CH: "ch", CU: "cu", FS: "fs", KN: "kn", ST: "st", SV: "sv" };
const NAMES: Record<string, string> = { "4-Seam Fastball": "Four-seamer", "Split-Finger": "Splitter" };
/** Every pitcher's pitches, the most used first. */
export function shapePitches(results: string, speeds: string): Map<number, Pitch[]> {
  const fast = new Map(readCsv(speeds, ["pitcher", "ff_avg_speed"]).map((r) => [r.pitcher, r])), out = new Map<number, Pitch[]>();
  for (const r of readCsv(results, ["player_id", "pitch_type", "pitch_name", "pitch_usage", "ba", "est_ba", "whiff_percent"])) {
    const id = Number(r.player_id), share = num(r.pitch_usage);
    if (share === undefined) continue;
    out.set(id, [...(out.get(id) ?? []), { name: NAMES[r.pitch_name] ?? r.pitch_name, share, speed: num(fast.get(r.player_id)?.[`${SPEED[r.pitch_type]}_avg_speed`]), avg: num(r.ba), fair: num(r.est_ba), whiff: num(r.whiff_percent) }]);
  }
  for (const list of out.values()) list.sort((a, b) => b.share - a.share);
  return out;
}

const dot = (v: number) => v.toFixed(3).replace(/^(-?)0/, "$1");
export const fmtReal = (k: string, v: number | undefined) => (v === undefined ? "–" : k === "ERA" ? v.toFixed(2) : dot(v));
export const fmtOf = (s: Stat, v: number | undefined) => (v === undefined ? "–" : `${v.toFixed(s.places)}${s.pct ? "%" : ""}`);
