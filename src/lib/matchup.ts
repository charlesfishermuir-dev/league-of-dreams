import { LOWER_IS_BETTER, type Matchup } from "./history";

export type CategorySplit = { away: string[]; tied: string[]; home: string[] };

/**
 * Who is winning each category. Returns null when the category numbers don't
 * add up to the official score, so a page never contradicts the result.
 */
export function categorySplit(m: Matchup, categories: string[]): CategorySplit | null {
  const s: CategorySplit = { away: [], tied: [], home: [] };
  for (const c of categories) {
    const a = m.away_stats[c], b = m.home_stats[c];
    if (a === undefined || b === undefined) return null;
    if (a === b) s.tied.push(c);
    else (((a > b) !== LOWER_IS_BETTER.has(c)) ? s.away : s.home).push(c);
  }
  return s.away.length === m.home_l && s.home.length === m.home_w && s.tied.length === m.home_t ? s : null;
}

/** The team ahead (or the winner, once final). Null when level. */
export const leaderOf = (m: Matchup) =>
  m.status === "upcoming" ? null : m.status === "final" ? m.winner_id : m.home_w > m.home_l ? m.home_id : m.home_l > m.home_w ? m.away_id : null;
