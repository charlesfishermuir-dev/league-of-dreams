import type { History, Matchup } from "./history";
import { teamLook, type Look } from "./teams";

/** The least a browser needs to show any regular-season matchup of a season without asking the server again. */
export type PeekGame = { id: number; week: number; away: number; home: number; score: [number, number, number]; winner: number | null; a: (number | null)[]; h: (number | null)[] };
export type PeekTeam = { name: string; manager: string; slug: string; look: Look };
export type PeekData = { year: number; categories: string[]; games: PeekGame[]; teams: Record<number, PeekTeam>; current: boolean };

const small = (n: number | undefined) => (n === undefined ? null : +n.toFixed(5));

export function peekData(h: History, year: number, matchups: Matchup[], categories: string[]): PeekData {
  const teams: PeekData["teams"] = {};
  for (const t of h.teamSeasons) {
    if (t.year !== year) continue;
    const slug = h.franchiseById.get(t.franchise_id)!.slug;
    teams[t.franchise_id] = { name: t.team_name, manager: t.manager_label, slug, look: teamLook(slug, year) };
  }
  return {
    year, categories, teams, current: !!h.seasons.find((s) => s.year === year)?.is_current,
    games: matchups.filter((m) => m.stage === "regular" && m.status === "final" && !m.all_play).map((m) => ({
      id: m.id, week: m.period ?? 0, away: m.away_id, home: m.home_id, score: [m.home_l, m.home_w, m.home_t], winner: m.winner_id,
      a: categories.map((k) => small(m.away_stats[k])), h: categories.map((k) => small(m.home_stats[k])),
    })),
  };
}
