import { cache } from "react";
import last from "../../data/trades_2026.json";
import type { DraftPick } from "./draft";
import { loadAllPicks } from "./draft-picks";
import { loadHistory } from "./history";
import { addDays, must, pos, today, type Player } from "./league";
import { loadLogs, loadStatSeason } from "./mlb";
import { grade, score, type Days, type Fate, type Graded } from "./report";
import { supabase } from "./supabase";
import { loadTrades, type Asset, type Trade } from "./trades";

/** Who really had each traded player in the last Fantrax season, by scripts/season_trades.py. */
const SAVED: Record<number, Record<string, Record<string, Fate>>> = { 2026: last as unknown as Record<string, Record<string, Fate>> };
export type Report = { year: number; over: boolean; graded: Graded[] };
const central = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/** The days each player was on a team, from the lineups the site keeps: he's in every one from the day he joins until the day he leaves. */
async function loadStays(players: number[], teams: number[], from: string): Promise<(team: number, player: number, since: string) => Days> {
  const paged = async <T>(q: (a: number, b: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const out: T[] = [];
    for (let n = 0; ; n += 1000) { const page = await must<T[]>(q(n, n + 999)); out.push(...page); if (page.length < 1000) return out; }
  };
  const [days, spots] = await Promise.all([
    paged<{ franchise_id: number; day: string }>((a, b) => supabase.from("lineup_days").select("franchise_id, day").in("franchise_id", teams).gte("day", from).order("day").order("franchise_id").range(a, b)),
    paged<{ franchise_id: number; day: string; player_id: number }>((a, b) => supabase.from("lineup_spots").select("franchise_id, day, player_id").in("player_id", players).gte("day", from).order("day").order("player_id").order("franchise_id").range(a, b)),
  ]);
  const there = new Set(spots.map((s) => `${s.franchise_id}:${s.player_id}:${s.day}`)), saved = Map.groupBy(days, (d) => d.franchise_id), now = today();
  return (team, player, since) => {
    const later = (saved.get(team) ?? []).map((d) => d.day).filter((d) => d >= since), i = later.findIndex((d) => there.has(`${team}:${player}:${d}`));
    if (i < 0 || later[i] > addDays(since, 1)) return [];
    const left = later.slice(i).find((d) => !there.has(`${team}:${player}:${d}`)), to = left ? addDays(left, -1) : now;
    return later[i] > now ? [] : [[later[i], to < now ? to : now]];
  };
}

/** Every trade this season with what it's been worth so far. */
export const loadReport = cache(async (): Promise<Report> => {
  const h = await loadHistory(), year = (h.seasons.find((s) => s.is_current) ?? h.seasons.at(-1)!).year, now = today();
  const [trades, season, picks] = await Promise.all([loadTrades(h, year), loadStatSeason(now).catch(() => null), loadAllPicks(h).then((l) => l.filter((p) => p.year === year))]);
  const saved = SAVED[year], over = year < Number(now.slice(0, 4)) || (season?.year === year && season.over);
  // A pick from this year's draft turns into whoever was taken with it.
  const used = (a: Asset, team: number): (DraftPick & { player_id?: number | null; picked_at?: string | null }) | "moved" | null => {
    const m = /^pick:(\d+)-(\d+)-(\d+)$/.exec(a.key), p = m && Number(m[1]) === year ? picks.find((x) => x.round === Number(m[2]) && x.origin_franchise_id === Number(m[3])) : null;
    return !p?.player ? null : p.franchise_id !== team ? "moved" : p;
  };
  const ours = trades.filter((t) => !saved?.[t.id]), all = ours.flatMap((t) => t.sides.flatMap((s) => s.got.map((a) => ({ a, p: a.pick ? used(a, s.id) : null }))));
  const men = [...new Set(all.flatMap(({ a, p }) => (a.id ? [a.id] : p && p !== "moved" && p.player_id ? [p.player_id] : [])))];
  const first = ours.map((t) => t.at ?? "").filter(Boolean).sort()[0];
  const stay = men.length && first ? await loadStays(men, [...new Set(ours.flatMap((t) => t.sides.map((s) => s.id)))], central(first)) : (): Days => [];
  const fate = (t: Trade, side: number, a: Asset): Fate | null => {
    const f = saved?.[t.id];
    if (f) { const x = f[a.key]; return x ? { ...x, days: cut(x.days, now), name: a.pick ? picks.find((p) => p.out?.id === x.id)?.name ?? undefined : undefined } : null; }
    if (!a.pick) return a.id && t.at ? { id: a.id, days: stay(side, a.id, central(t.at)) } : null;
    const p = used(a, side);
    if (!p || p === "moved") return p && { moved: true };
    return p.player_id ? { id: p.player_id, name: p.player ?? "", days: p.picked_at ? stay(side, p.player_id, central(p.picked_at)) : [] } : null;
  };
  const ids = [...new Set(trades.flatMap((t) => t.sides.flatMap((s) => s.got.flatMap((a) => { const f = fate(t, s.id, a); return f?.id && f.days?.length ? [f.id] : []; }))))];
  const [logs, players] = await Promise.all([
    ids.length ? loadLogs(ids, year, over ? 86_400 : 900) : new Map() as Awaited<ReturnType<typeof loadLogs>>,
    ids.length ? must<Player[]>(supabase.from("players").select("id, positions, extra_positions, hitter").in("id", ids)) : [],
  ]);
  const who = new Map(players.map((p) => [p.id, p]));
  return { year, over, graded: grade(trades, fate, (id, days) => { const p = who.get(id); return p ? score(logs.get(id), days, pos(p), p.hitter) : null; }) };
});
const cut = (days: Days | undefined, now: string): Days => (days ?? []).filter(([a]) => a <= now).map(([a, b]) => [a, b < now ? b : now]);
