import { cache } from "react";
import outlook from "../../data/outlook.json";
import { must, PLAYER_COLUMNS, pos, today, type Player } from "./league";
import { loadStatSeason } from "./mlb";
import { elapsed, expect, rate, SIDES, threeYears, type Entry, type Forecast, type Line, type Rating, type Side } from "./rankings";
import { supabase } from "./supabase";

export type View = "next" | "season" | "three";
export type Ranked = Rating & { player: Player };
type Known = { hit?: Forecast; pit?: Forecast; age: number };
const PLAYERS = outlook.players as unknown as Record<string, Known>, FRESH = outlook.fresh as unknown as Record<string, Forecast>;

const pitches = (p: Player) => pos(p).some((x) => x === "SP" || x === "RP");
const innings = (s = "0") => { const [a, b] = s.split("."); return Number(a) + Number(b ?? 0) / 3; };
/** His stats as numbers, only for the jobs our league counts him at (a shortstop's emergency inning isn't pitching). */
function lineOf(p: Player): Line {
  const read = (side: Side, t: "AB" | "IP") => (p.stats[t] === undefined ? {} : { [t]: t === "IP" ? innings(p.stats.IP) : Number(p.stats.AB), ...Object.fromEntries(SIDES[side].map((c) => [c, Number(p.stats[c]) || 0])) });
  return { ...(p.hitter && read("hit", "AB")), ...(pitches(p) && read("pit", "IP")) };
}

/** Every big leaguer rated each way: this season's play, the forecast, and three years. `year` is the season with stats, `next` the one forecast (null when it needs redoing). */
export const loadRankings = cache(async () => {
  const page = (n: number) => must<Player[]>(supabase.from("players").select(PLAYER_COLUMNS).eq("level", 1).order("id").range(n * 1000, n * 1000 + 999));
  const [pages, season] = await Promise.all([Promise.all([page(0), page(1)]), loadStatSeason(today()).catch(() => null)]);
  const players = pages.flat(), byId = new Map(players.map((p) => [p.id, p])), lines = new Map(players.map((p) => [p.id, lineOf(p)]));
  const full = (r: Rating[]): Ranked[] => r.map((x) => ({ ...x, player: byId.get(x.id)! }));
  const entry = (p: Player, line: Line): Entry => ({ id: p.id, pos: pos(p), line });
  const year = season?.year ?? outlook.year - 1, on = year === outlook.year, stale = year > outlook.year || (on && !!season?.over);
  const gone = on ? elapsed([...lines.values()].map((line) => ({ line }))) : 0;
  const ahead = (p: Player): Line => {
    const now = lines.get(p.id)!, known = PLAYERS[p.id], seen = on ? now : {};
    const f = (side: Side, t: number | undefined) => known?.[side] ?? (on && t ? FRESH[side === "hit" ? "hit" : pos(p).includes("SP") ? "SP" : "RP"] : undefined);
    return { ...(p.hitter && expect("hit", f("hit", now.AB), seen, gone)), ...(pitches(p) && expect("pit", f("pit", now.IP), seen, gone)) };
  };
  const next = stale ? [] : full(rate(players.map((p) => entry(p, ahead(p)))));
  const three = next.map((r) => ({ ...r, value: threeYears(r.value, PLAYERS[r.id]?.age ?? 25, outlook.later) })).sort((a, b) => b.value - a.value || a.rank - b.rank);
  const seen: Record<string, number> = {};
  three.forEach((r, i) => { r.rank = i + 1; r.posRank = seen[r.pos] = (seen[r.pos] ?? 0) + 1; });
  return { year, next: stale ? null : outlook.year, on, views: { season: full(rate(players.map((p) => entry(p, lines.get(p.id)!)))), next, three } as Record<View, Ranked[]> };
});

/** Does he play there? "P" is any pitcher and "UT" any hitter. */
export const playsAt = (p: Player, at: string) => !at || (at === "UT" ? p.hitter : at === "P" ? pitches(p) : pos(p).includes(at));

/** The ranking to act on today (the forecast, or this season's when there isn't one) and how to say someone's place in it. */
export const loadRanks = cache(async () => {
  const r = await loadRankings(), list = r.next ? r.views.next : r.views.season, at = new Map(list.map((x) => [x.id, x.rank]));
  const when = r.next ? (r.on ? `for the rest of ${r.next}` : `for ${r.next}`) : `in ${r.year}`;
  const long = new Map((r.next ? r.views.three : []).map((x) => [x.id, x.rank]));
  return { list, when, long, place: (id: number) => (at.has(id) ? `No. ${at.get(id)} ${when}` : `Not ranked ${when}`) };
});
