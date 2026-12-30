import { managerTotals, type Franchise, type History, type ManagerTotals, type Matchup } from "./history";
import { categorySplit } from "./matchup";
import { list, teamLook, word, type Look } from "./teams";

export type Person = ManagerTotals & { look: Look; team: Franchise; /** The team now, or the last name they played under. */ teamName: string };
/** One meeting, always told with the first manager on the left ("away") and the second on the right ("home"). */
export type Meeting = Matchup & { won: "a" | "b" | null };
export type CategoryTally = { cat: string; a: number; t: number; b: number };

export function people(h: History): Person[] {
  const bySlug = new Map(h.franchises.map((f) => [f.slug, f]));
  return managerTotals(h).filter((m) => m.managerSlug)
    .map((m) => ({ ...m, team: bySlug.get(m.franchiseSlugs.at(-1)!)!, look: teamLook(m.franchiseSlugs.at(-1)!, m.last), teamName: m.active ? bySlug.get(m.franchiseSlugs.at(-1)!)!.name : m.latestTeam }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.manager.localeCompare(b.manager));
}

/** Two people who ran the same team would wear the same color, so whoever isn't there now goes neutral. */
export function apart(a: Person, b: Person): [Person, Person] {
  if (a.look.color !== b.look.color) return [a, b];
  const plain = (p: Person): Person => ({ ...p, look: { ...p.look, color: "#6d7075", ink: "#ffffff", trim: "#ffffff" } });
  return a.active ? [a, plain(b)] : [plain(a), b];
}

const STAGE_ORDER = { regular: 0, third_place: 1, semifinal: 1, final: 2 };

/** Every finished meeting between two managers, newest first. 2020's all-play weeks are left out, as everywhere else. */
export function meetings(h: History, a: string, b: string): Meeting[] {
  const who = (m: Matchup, id: number) => h.teamSeason.get(`${m.year}:${id}`)?.manager_label;
  return h.matchups.flatMap((m): Meeting[] => {
    if (m.all_play || m.status !== "final") return [];
    const home = who(m, m.home_id), away = who(m, m.away_id);
    if (!(home === b && away === a) && !(home === a && away === b)) return [];
    const x = away === a ? m : {
      ...m, home_id: m.away_id, away_id: m.home_id, home_seed: m.away_seed, away_seed: m.home_seed,
      home_w: m.home_l, home_l: m.home_w, home_stats: m.away_stats, away_stats: m.home_stats,
    };
    return [{ ...x, won: x.winner_id === null ? null : x.winner_id === x.away_id ? "a" : "b" }];
  }).sort((x, y) => y.year - x.year || STAGE_ORDER[y.stage] - STAGE_ORDER[x.stage] || (y.period ?? 0) - (x.period ?? 0));
}

export const tally = (ms: Meeting[]) => ({
  a: ms.filter((m) => m.won === "a").length, b: ms.filter((m) => m.won === "b").length, t: ms.filter((m) => m.won === null).length,
});

/** How often each side has won each category, from meetings whose numbers add up to the official score. */
export function byCategory(h: History, ms: Meeting[]): { rows: CategoryTally[]; counted: number } {
  const cats = new Map(h.seasons.map((s) => [s.year, s.categories]));
  const rows = new Map<string, CategoryTally>();
  let counted = 0;
  for (const m of ms) {
    const s = categorySplit(m, cats.get(m.year) ?? []);
    if (!s) continue;
    counted++;
    const add = (list: string[], k: "a" | "b" | "t") => list.forEach((cat) => {
      const r = rows.get(cat) ?? { cat, a: 0, t: 0, b: 0 };
      r[k]++;
      rows.set(cat, r);
    });
    add(s.away, "a"); add(s.home, "b"); add(s.tied, "t");
  }
  const order = h.seasons.at(-1)?.categories ?? [];
  const at = (c: string) => (order.indexOf(c) + 1 || 99);
  return { rows: [...rows.values()].sort((x, y) => at(x.cat) - at(y.cat)), counted };
}

/** "Kevin Porter leads 13-4-1 and has won the last three." */
export function story(a: string, b: string, ms: Meeting[]): string {
  const { a: w, b: l, t } = tally(ms);
  if (!ms.length) return "";
  const score = (x: number, y: number) => `${x}-${y}${t ? `-${t}` : ""}`;
  const last = ms[0].won;
  let run = 0;
  while (last && ms[run]?.won === last) run++;
  const streak = last === "a" ? a : b, leader = w > l ? a : b;
  const lead = w === l ? `Level at ${score(w, l)}` : `${leader} leads ${score(Math.max(w, l), Math.min(w, l))}`;
  if (run < 2) return `${lead}.`;
  if (run === ms.length) return `${streak} has won all ${word(run)} meetings on record.`;
  return w !== l && streak === leader ? `${lead} and has won the last ${word(run)}.` : `${lead}. ${streak} has won the last ${word(run)}.`;
}

/** "They have met in the playoffs four times, once for the championship. Thomas Nations won three." */
export function playoffStory(a: string, b: string, ms: Meeting[]): string {
  const p = ms.filter((m) => m.stage !== "regular"), finals = p.filter((m) => m.stage === "final"), { a: w, b: l } = tally(p);
  const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${word(n)} times`);
  if (!p.length) return "";
  const met = `They have met in the playoffs ${times(p.length)}`;
  const title = !finals.length ? "" : finals.length === p.length ? `, ${p.length === 1 ? "" : p.length === 2 ? "both times " : "every time "}for the championship` : `, ${times(finals.length)} for the championship`;
  const won = w === l ? "They split them." : p.length === 1 ? `${w ? a : b} won.` : `${w > l ? a : b} won ${Math.min(w, l) === 0 ? (p.length === 2 ? "both" : `all ${word(p.length)}`) : word(Math.max(w, l))}.`;
  return `${met}${title}. ${won}`;
}

/** Seasons both managers were in the league, oldest first. */
function shared(a: Person, b: Person, h: History): number[] {
  const seasons = (p: Person) => new Set(h.teamSeasons.filter((t) => t.manager_label === p.manager).map((t) => t.year));
  const mine = seasons(a);
  return [...seasons(b)].filter((y) => mine.has(y)).sort();
}

/** "Since 2019", for any pair whose record starts partway through their time together. */
export function counted(a: Person, b: Person, h: History, ms: Meeting[]): string {
  if (!missing(a, b, h)) return "";
  const from = Math.min(...h.matchups.filter((m) => m.stage === "regular").map((m) => m.year));
  return ms.some((m) => m.year < from) ? `Since ${from}, plus earlier playoffs` : `Since ${from}`;
}

/** What the record can't show: seasons together from before weekly results were kept. Empty when nothing is missing. */
export function missing(a: Person, b: Person, h: History): string {
  const from = Math.min(...h.matchups.filter((m) => m.stage === "regular").map((m) => m.year));
  const early = shared(a, b, h).filter((y) => y < from);
  if (!early.length) return "";
  const years = early.length > 3 ? `${word(early.length)} seasons together before ${from}` : `season${early.length > 1 ? "s" : ""} together in ${list(early)}`;
  return `Not the full count: we don\u2019t have weekly results from their ${years}, so only playoff meetings count from then.`;
}

/** Why two managers have no meetings on record. */
export function neverMet(a: Person, b: Person, h: History): string {
  const both = shared(a, b, h);
  if (!both.length) return `${a.manager} and ${b.manager} were never in the league in the same season.`;
  const years = both.length > 3 ? `${word(both.length)} seasons` : list(both);
  return `${a.manager} and ${b.manager} were both in the league for ${years}, but never met in the playoffs. Weekly results only go back to 2019.`;
}

export type Pair = { a: Person; b: Person; w: number; l: number; t: number; met: number; playoffs: number; finals: number };
/** Every two managers who have met, in the page's own order. */
export function pairs(h: History): Pair[] {
  const all = people(h).sort((x, y) => (x.managerSlug < y.managerSlug ? -1 : 1));
  return all.flatMap((a, i) => all.slice(i + 1).flatMap((b): Pair[] => {
    const ms = meetings(h, a.manager, b.manager), n = tally(ms);
    return ms.length ? [{ a, b, w: n.a, l: n.b, t: n.t, met: ms.length, playoffs: ms.filter((m) => m.stage !== "regular").length, finals: ms.filter((m) => m.stage === "final").length }] : [];
  }));
}
