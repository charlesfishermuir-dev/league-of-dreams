import { cache } from "react";
import outlook from "../../data/outlook.json";
import futures from "../../data/prospects.json";
import { must, PLAYER_COLUMNS, pos, today, type Player } from "./league";
import { loadStatSeason } from "./mlb";
import { elapsed, expect, order, rate, SIDES, threeYears, type Entry, type Forecast, type Line, type Rating, type Side } from "./rankings";
import { supabase } from "./supabase";

export type View = "next" | "season" | "three" | "prospects";
/** Someone still a rookie: what players like him went on to be worth, from scripts/prospects.ts. `drafted` is his year and overall pick in MLB's draft. */
export type Prospect = { rank: number; one: number; three: number; five: number; level: number; age: number; drafted: [number, number] | null };
export type Ranked = Rating & { player: Player; prospect?: Prospect };
const PROSPECTS = new Map((futures.players as number[][]).map(([id, one, three, five, level, age, y, pick], i) => [id, { rank: i + 1, one, three, five, level, age, drafted: pick ? [y, pick] : null } as Prospect]));
const LISTED = 400; // how many prospects the site lists; the rest are only looked up one by one
const ROOKIE = { AB: 130, IP: 50 };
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
  const top = [...PROSPECTS.keys()].slice(0, LISTED), some = (ids: number[]) => must<Player[]>(supabase.from("players").select(PLAYER_COLUMNS).in("id", ids));
  const [pages, young, season] = await Promise.all([Promise.all([page(0), page(1)]), Promise.all([some(top.slice(0, 200)), some(top.slice(200))]), loadStatSeason(today()).catch(() => null)]);
  const players = pages.flat(), byId = new Map([...young.flat(), ...players].map((p) => [p.id, p])), lines = new Map(players.map((p) => [p.id, lineOf(p)]));
  const full = (r: Rating[]): Ranked[] => r.map((x) => ({ ...x, player: byId.get(x.id)! }));
  const entry = (p: Player, line: Line): Entry => ({ id: p.id, pos: pos(p), line });
  const year = season?.year ?? outlook.year - 1, on = year === outlook.year, stale = year > outlook.year || (on && !!season?.over);
  const gone = on ? elapsed([...lines.values()].map((line) => ({ line }))) : 0;
  const ahead = (p: Player): Line => {
    const now = lines.get(p.id)!, known = PLAYERS[p.id], seen = on ? now : {};
    const f = (side: Side, t: number | undefined) => known?.[side] ?? (on && t ? FRESH[side === "hit" ? "hit" : pos(p).includes("SP") ? "SP" : "RP"] : undefined);
    return { ...(p.hitter && expect("hit", f("hit", now.AB), seen, gone)), ...(pitches(p) && expect("pit", f("pit", now.IP), seen, gone)) };
  };
  // Rookies go by the prospect model until they've played enough this season to be judged like everyone else.
  const rookie = (id: number) => { const now = on ? lines.get(id) : undefined; return futures.year === outlook.year && !((now?.AB ?? 0) > ROOKIE.AB || (now?.IP ?? 0) > ROOKIE.IP) ? PROSPECTS.get(id) : undefined; };
  const job = (p: Player) => ["C", "SS", "2B", "3B", "OF", "1B", "SP", "RP"].find((x) => pos(p).includes(x)) ?? "UT";
  const blank = (p: Player, value: number): Ranked => ({ id: p.id, value, cats: {}, pos: job(p), share: 0, rank: 0, posRank: 0, player: p, prospect: rookie(p.id) });
  const known = stale ? [] : full(rate(players.map((p) => entry(p, ahead(p))))).filter((r) => !rookie(r.id)), kids = stale ? [] : [...byId.values()].filter((p) => rookie(p.id));
  const add = (list: Ranked[], v: (k: Prospect) => number, least: number) => order([...list, ...kids.filter((p) => v(rookie(p.id)!) >= least).map((p) => blank(p, v(rookie(p.id)!)))]);
  const next = add(known.map((r) => ({ ...r })), (k) => k.one, 0.3);
  const three = add(known.map((r) => ({ ...r, value: threeYears(r.value, PLAYERS[r.id]?.age ?? 25, outlook.later) })), (k) => k.three, 0.3);
  const prospects = order(kids.filter((p) => rookie(p.id)!.rank <= LISTED).map((p) => blank(p, rookie(p.id)!.five)));
  return { year, next: stale ? null : outlook.year, on, views: { season: full(rate(players.map((p) => entry(p, lines.get(p.id)!)))), next, three, prospects } as Record<View, Ranked[]> };
});

/** Does he play there? "P" is any pitcher and "UT" any hitter. */
export const playsAt = (p: Player, at: string) => !at || (at === "UT" ? p.hitter : at === "P" ? pitches(p) : pos(p).includes(at));

/** The ranking to act on today (the forecast, or this season's when there isn't one) and how to say someone's place in it. */
export const loadRanks = cache(async () => {
  const r = await loadRankings(), list = r.next ? r.views.next : r.views.season, at = new Map(list.map((x) => [x.id, x.rank]));
  const when = r.next ? (r.on ? `for the rest of ${r.next}` : `for ${r.next}`) : `in ${r.year}`;
  const long = new Map((r.next ? r.views.three : []).map((x) => [x.id, x.rank]));
  const young = new Map(r.views.prospects.map((x) => [x.id, x.rank]));
  return { list, when, long, prospects: r.views.prospects, place: (id: number) => (young.has(id) ? `No. ${young.get(id)} prospect` : at.has(id) ? `No. ${at.get(id)} ${when}` : `Not ranked ${when}`) };
});
