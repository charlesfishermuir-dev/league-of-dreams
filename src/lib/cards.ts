import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, loadConfig, loadLineup, loadTeamPlayers, posLabel, today, type Player } from "./league";
import { fmtStat } from "./history";
import { cat, loadForm, loadPhotos, loadStatSeason } from "./mlb";
import { playerHref } from "./player-href";
import { loadHeadshots } from "./players";
import { loadRanks } from "./rank-list";
import { loadExpected } from "./savant-data";

// Players as the managers' pages list them: who he is, his season and his last 15 days.

export type Card = {
  id: number; name: string; href: string; pos: string; club: string; photo: string | null; il: boolean; minors: boolean; pit: boolean;
  season: string[] | null; form: string[] | null;
  /** He's in an IL slot, so he doesn't take up a roster spot. */
  inIl: boolean;
  /** Where our rankings put him, in words. Only on the pages that ask for it. */
  rank?: string;
  /** What Baseball Savant expected of him, in words. Pickups and Trades only. */
  expected?: string;
};
export const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PIT = ["W", "L", "SV", "K", "ERA", "WHIP"];

export async function toCards(players: Player[], inIl: Set<number> = new Set()): Promise<Card[]> {
  const now = today(), season = await loadStatSeason(now).catch(() => null), until = season?.over ? season.end : now;
  const [mlb, faces, form] = await Promise.all([
    loadPhotos(),
    loadHeadshots(Number(now.slice(0, 4))).then((m) => (m.size ? m : loadHeadshots(Number(now.slice(0, 4)) - 1))),
    season ? loadForm(players.map((p) => p.id), addDays(until, -14), until).catch(() => null) : null,
  ]);
  return players.map((p) => {
    const pit = !p.hitter, keys = pit ? PIT : HIT, f = form?.get(p.id)?.[pit ? "pitching" : "hitting"];
    return {
      id: p.id, name: p.name, href: playerHref(p.id, p.name), pos: posLabel(p).replaceAll(",", "/"), club: p.team ?? "No team", photo: mlb ? mlb(p.id, 120) : faces.get(p.id) ?? null,
      il: p.on_il, minors: p.level > 1, pit, inIl: inIl.has(p.id), season: keys.some((k) => p.stats[k] !== undefined) ? keys.map((k) => p.stats[k] ?? "–") : null, form: f ? keys.map((k) => fmtStat(k, cat(f, k))) : null,
    };
  });
}
/** The same cards with each player's place in our rankings. */
export async function ranked(cards: Card[]): Promise<Card[]> {
  const { place } = await loadRanks();
  return cards.map((p) => ({ ...p, rank: place(p.id) }));
}
/** Cards with what Savant expected of each player. */
export async function withExpected(cards: Card[]): Promise<Card[]> {
  const { words } = await loadExpected();
  return cards.map((p) => ({ ...p, expected: words(p.id, p.pit) }));
}
/** For choosing keepers: his place over three years too, best first. Someone we can't rank goes last, in the order he came. */
export async function rankedToKeep(cards: Card[]): Promise<Card[]> {
  const { place, long } = await loadRanks(), at = (p: Card) => long.get(p.id) ?? 1e6;
  return cards.map((p) => ({ ...p, rank: long.has(p.id) ? `${place(p.id)}, No. ${long.get(p.id)} over three years` : place(p.id) })).sort((a, b) => at(a) - at(b));
}
export const statYear = async () => (await loadStatSeason(today()).catch(() => null))?.year ?? null;

export type Roster = { cards: Card[]; used: number; max: number };
/** A team's players and how full its roster is, the way the database counts it: tomorrow's lineup, IL slots left out. */
export async function loadRosterCards(db: Pick<SupabaseClient, "from" | "rpc">, team: number): Promise<Roster> {
  const [players, lineup, config] = await Promise.all([loadTeamPlayers(db, team), loadLineup(db, team, addDays(today(), 1)), loadConfig(db)]);
  const cards = await toCards(players, new Set(lineup.filter((l) => l.slot === "IL").map((l) => l.player.id)));
  return { cards, used: cards.filter((c) => !c.inIl).length, max: config?.max_roster ?? 0 };
}
