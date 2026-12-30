import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";

// Reading the league we run ourselves (rosters, lineups, trades, draft). Every rule is
// enforced in the database (supabase/migrations/0013_own_league.sql); pages only show and ask.

export type Config = {
  year: number; visible: boolean; live: boolean; lineups_open: boolean; claims_open: boolean; trades_open: boolean;
  trade_deadline: string | null; keeper_deadline: string | null; keepers_final: boolean;
  max_keepers: number; max_roster: number; max_injured: number; max_weekly_claims: number;
};
export type Player = {
  id: number; name: string; team_id: number | null; team: string | null; positions: string[]; extra_positions: string[];
  hitter: boolean; on_il: boolean; mlb_status: string | null; level: number; stats: Record<string, string>;
};
export type Game = { pk: number; day: string; start_at: string | null; state: string; detail: string | null; home_team: number; away_team: number };
export type Pick = { id: number; year: number; round: number; origin_id: number; owner_id: number };
export type Franchise = { id: number; slug: string; name: string };
type Db = Pick2<SupabaseClient, "from" | "rpc">;
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };

export const PLAYER_COLUMNS = "id, name, team_id, team, positions, extra_positions, hitter, on_il, mlb_status, level, stats";
export const SLOTS = ["C", "1B", "2B", "3B", "SS", "INF", "OF", "UT", "SP", "RP", "P", "BN", "IL"];
export const CATS = ["R", "HR", "RBI", "SB", "AVG", "OPS", "W", "L", "SV", "K", "ERA", "WHIP"];

export async function must<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
}

/** The league's settings, or null when the league tables aren't in the database yet. */
export const loadConfig = cache(async (db: Db = supabase): Promise<Config | null> => {
  const { data } = await db.from("league_config").select("*").maybeSingle();
  return (data as Config) ?? null;
});

export async function loadFranchises(db: Db): Promise<Franchise[]> {
  return must(db.from("franchises").select("id, slug, name").eq("active", true).order("name"));
}

/** Today in the league's time zone, as YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const fmtDate = (day: string, o: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";

/** A team's lineup in force on a day: each player with his slot. */
export async function loadLineup(db: Db, team: number, day: string): Promise<{ slot: string; player: Player }[]> {
  const saved = await must<{ day: string }[]>(db.from("lineup_days").select("day").eq("franchise_id", team).lte("day", day).order("day", { ascending: false }).limit(1));
  if (!saved.length) return [];
  const spots = await must<{ slot: string; players: Player }[]>(
    db.from("lineup_spots").select(`slot, players(${PLAYER_COLUMNS})`).eq("franchise_id", team).eq("day", saved[0].day));
  return spots.map((s) => ({ slot: s.slot, player: s.players }))
    .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || Number(b.player.hitter) - Number(a.player.hitter) || a.player.name.localeCompare(b.player.name));
}

/** Everyone a team owns right now. */
export async function loadTeamPlayers(db: Db, team: number): Promise<Player[]> {
  const rows = await must<{ players: Player }[]>(db.from("roster_spots").select(`players(${PLAYER_COLUMNS})`).eq("franchise_id", team));
  return rows.map((r) => r.players).sort((a, b) => Number(b.hitter) - Number(a.hitter) || a.name.localeCompare(b.name));
}

export async function loadPicks(db: Db, team: number): Promise<Pick[]> {
  return must(db.from("pick_assets").select("*").eq("owner_id", team).order("year").order("round").order("origin_id"));
}

export const pos = (p: Player) => [...new Set([...p.positions, ...p.extra_positions])];
export const posLabel = (p: Player) => pos(p).join(",") || (p.hitter ? "UT" : "—");

/** Slots a player may fill (the database checks again when saving). */
export function slotsFor(p: Player): string[] {
  const has = pos(p);
  return SLOTS.filter((s) =>
    s === "BN" ? true : s === "IL" ? p.on_il : s === "UT" ? p.hitter
      : s === "INF" ? has.some((x) => ["1B", "2B", "3B", "SS"].includes(x))
        : s === "P" ? has.some((x) => ["SP", "RP"].includes(x)) : has.includes(s));
}

export function pickLabel(p: Pick, names: Map<number, string>) {
  return `${p.year} Round ${p.round}${p.origin_id !== p.owner_id ? ` (from ${names.get(p.origin_id)})` : ""}`;
}

/** Playing time it takes to be ranked by a rate; anyone with less is listed after everyone with enough. */
export const ENOUGH = { IP: 20, AB: 100 };

/** Search or list players. Free agents only when `owned` is given. Sorted by a season stat. */
export async function findPlayers(db: Db, o: { q?: string; pos?: string; sort?: string; owned?: Set<number>; limit?: number }): Promise<Player[]> {
  const all: Player[] = [];
  const text = (o.q ?? "").normalize("NFKD").replace(/[^a-zA-Z .'-]/g, "").toLowerCase().trim();
  for (let from = 0; from < 8000; from += 1000) {
    let query = db.from("players").select(PLAYER_COLUMNS).order("id").range(from, from + 999);
    query = text ? query.ilike("search_name", `%${text}%`) : query.eq("level", 1).neq("stats", "{}");
    if (o.pos === "P") query = query.overlaps("positions", ["SP", "RP"]);
    else if (o.pos && o.pos !== "UT") query = query.contains("positions", [o.pos]);
    if (o.pos === "UT") query = query.eq("hitter", true);
    const rows = await must<Player[]>(query);
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  const sort = o.sort ?? "";
  const low = sort === "ERA" || sort === "WHIP", rate = sort === "AVG" || sort === "OPS";
  const v = (p: Player) => { const n = parseFloat(p.stats[sort] ?? ""); return Number.isNaN(n) ? (low ? Infinity : -Infinity) : low && parseFloat(p.stats.IP ?? "0") < ENOUGH.IP ? 900 + n : rate && parseFloat(p.stats.AB ?? "0") < ENOUGH.AB ? n - 900 : n; };
  return all.filter((p) => !o.owned?.has(p.id))
    .sort((a, b) => (low ? v(a) - v(b) : v(b) - v(a)) || a.level - b.level || a.name.localeCompare(b.name))
    .slice(0, o.limit ?? 60);
}

export async function loadOwned(db: Db): Promise<Map<number, number>> {
  const rows = await must<{ player_id: number; franchise_id: number }[]>(db.from("roster_spots").select("player_id, franchise_id").limit(1000));
  return new Map(rows.map((r) => [r.player_id, r.franchise_id]));
}
