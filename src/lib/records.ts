import { inSeasonRecords, winPct, type History, type Matchup, type TeamSeason } from "./history";

/** Everything on the Records page, worked out from results. 2020 follows the rules in history.ts. */

const by = <T,>(xs: T[], key: (x: T) => number) => {
  const out = new Map<number, T[]>();
  for (const x of xs) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
};

/** Runs of back-to-back years. */
export function runsOf(years: number[]): number[][] {
  const out: number[][] = [];
  for (const y of [...years].sort((a, b) => a - b)) {
    const r = out.at(-1);
    if (r && r.at(-1) === y - 1) r.push(y); else out.push([y]);
  }
  return out;
}

/** Seasons that are over. A season still being played can't hold a "fewest" or "worst" record yet. */
const finished = (h: History) => {
  const done = new Set(h.teamSeasons.filter((t) => t.finish === "champion").map((t) => t.year));
  return h.teamSeasons.filter((t) => done.has(t.year));
};
export const recordSeasons = (h: History) => finished(h).filter(inSeasonRecords);

export const pctOf = (t: TeamSeason) => winPct(t.wins, t.losses, t.ties);
export const bestSeasons = (h: History) => recordSeasons(h).sort((a, b) => pctOf(b) - pctOf(a) || a.year - b.year);

export type TitleRun = { franchise: number; years: number[] };
/** Championships won in a row, longest run first, earliest first on a tie. */
export function titleRuns(h: History): TitleRun[] {
  const wins = h.teamSeasons.filter((t) => t.finish === "champion");
  return [...by(wins, (t) => t.franchise_id)]
    .flatMap(([franchise, ts]) => runsOf(ts.map((t) => t.year)).map((years) => ({ franchise, years })))
    .sort((a, b) => b.years.length - a.years.length || a.years[0] - b.years[0]);
}

export type Mark = { franchise: number; n: number; years: number[] };
/** Franchises with the most seasons matching a test. Everyone tied for the lead is included. */
export function most(h: History, test: (t: TeamSeason) => boolean): Mark[] {
  const all = [...by(finished(h).filter(test), (t) => t.franchise_id)].map(([franchise, ts]) => ({ franchise, n: ts.length, years: ts.map((t) => t.year).sort((a, b) => a - b) }));
  const top = Math.max(0, ...all.map((m) => m.n));
  return all.filter((m) => m.n === top);
}
/** The longest unbroken run of seasons matching a test. */
export function longestRun(h: History, test: (t: TeamSeason) => boolean): Mark[] {
  const all = [...by(finished(h).filter(test), (t) => t.franchise_id)].flatMap(([franchise, ts]) => runsOf(ts.map((t) => t.year)).map((years) => ({ franchise, n: years.length, years })));
  const top = Math.max(0, ...all.map((m) => m.n));
  return all.filter((m) => m.n === top);
}
export function isLast(h: History) {
  const size = new Map<number, number>();
  for (const t of h.teamSeasons) size.set(t.year, Math.max(size.get(t.year) ?? 0, t.place));
  return (t: TeamSeason) => t.place === size.get(t.year);
}
/** Teams still in the league that have played the most seasons without a championship. */
export function longestWait(h: History): Mark[] {
  const all = h.franchises.filter((f) => f.active).flatMap((f) => {
    const ts = finished(h).filter((t) => t.franchise_id === f.id);
    return !ts.length || ts.some((t) => t.finish === "champion") ? [] : [{ franchise: f.id, n: ts.length, years: ts.filter((t) => t.finish === "runner_up").map((t) => t.year).sort((a, b) => a - b) }];
  });
  const top = Math.max(0, ...all.map((m) => m.n));
  return all.filter((m) => m.n === top);
}

// ---------- weeks (weekly results start in 2019; 2020's all-play weeks are left out) ----------

export type Week = { m: Matchup; franchise: number; opponent: number; year: number; week: number; w: number; l: number; t: number; result: "W" | "L" | "T"; stats: Matchup["home_stats"] };
export function teamWeeks(h: History): Week[] {
  return h.matchups.filter((m) => m.stage === "regular" && m.status === "final" && !m.all_play && m.period !== null).flatMap((m): Week[] => {
    const base = { m, year: m.year, week: m.period!, t: m.home_t };
    const res = (id: number) => (m.winner_id === null ? "T" : m.winner_id === id ? "W" : "L");
    return [
      { ...base, franchise: m.home_id, opponent: m.away_id, w: m.home_w, l: m.home_l, result: res(m.home_id), stats: m.home_stats ?? {} },
      { ...base, franchise: m.away_id, opponent: m.home_id, w: m.home_l, l: m.home_w, result: res(m.away_id), stats: m.away_stats ?? {} },
    ];
  }).sort((a, b) => a.year - b.year || a.week - b.week);
}
/** Weeks where one team took every category. */
export const sweeps = (weeks: Week[]) => weeks.filter((w) => w.w > 0 && w.l === 0 && w.t === 0);

/** The stats with a single-week record: ones that count up. */
export const WEEK_CATS: [string, string][] = [["HR", "Home runs"], ["R", "Runs"], ["RBI", "Runs batted in"], ["SB", "Stolen bases"], ["K", "Strikeouts"], ["W", "Pitching wins"], ["SV", "Saves"]];
export function weekHigh(weeks: Week[], cat: string) {
  const have = weeks.filter((w) => w.stats[cat] !== undefined && w.stats[cat] !== null);
  const top = Math.max(...have.map((w) => w.stats[cat]));
  return { cat, top, who: have.filter((w) => w.stats[cat] === top) };
}

/** The longest run of weeks matching a test. Carries from one season into the next, but not across a missing year. */
export function weekRun(weeks: Week[], test: (w: Week) => boolean): Week[][] {
  let best: Week[][] = [];
  for (const ws of by(weeks, (w) => w.franchise).values()) {
    let run: Week[] = [];
    for (const w of ws) {
      if (run.length && w.year - run.at(-1)!.year > 1) run = [];
      if (!test(w)) { run = []; continue; }
      run = [...run, w];
      if (run.length > (best[0]?.length ?? 0)) best = [run];
      else if (run.length === best[0]?.length) best.push(run);
    }
  }
  return best;
}

/** Full seasons by weeks won, fewest first. */
export function fewestWins(h: History, weeks: Week[]) {
  const done = new Set(recordSeasons(h).map((t) => t.year));
  const seasons = new Map<string, Week[]>();
  for (const w of weeks) if (done.has(w.year)) seasons.set(`${w.year}:${w.franchise}`, [...(seasons.get(`${w.year}:${w.franchise}`) ?? []), w]);
  const n = (ws: Week[], r: string) => ws.filter((w) => w.result === r).length;
  return [...seasons.values()].map((ws) => ({ ws, w: n(ws, "W"), l: n(ws, "L"), t: n(ws, "T") })).sort((a, b) => a.w - b.w || b.l - a.l);
}

/** Playoff matchups by winning margin, championships first on a tie. */
export function blowouts(h: History) {
  const gap = (m: Matchup) => Math.abs(m.home_w - m.home_l);
  return h.matchups.filter((m) => m.stage !== "regular" && m.status === "final")
    .sort((a, b) => gap(b) - gap(a) || Number(b.stage === "final") - Number(a.stage === "final") || b.year - a.year);
}
