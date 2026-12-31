import { cache } from "react";
import ids from "../../data/player_ids.json";
import finished from "../../data/season_rosters.json";
import { loadAllPicks, type Pick } from "./draft-picks";
import type { History } from "./history";
import { loadConfig, loadOwned, must, PLAYER_COLUMNS, type Player } from "./league";
import type { Transaction } from "./live";
import { supabase } from "./supabase";
import { teamLook, type Look } from "./teams";

const FANTRAX = ids as Record<string, { mlb_id: number; name: string }>;
/** Fantrax's player id -> MLB's. The league's rosters and moves still use Fantrax's until it's switched over; ours are MLB's, as "mlb:660271". */
export const mlbId = (fantrax: string | null | undefined): number | undefined => (fantrax ? FANTRAX[fantrax]?.mlb_id ?? (/^(?:mlb:)?\d{5,7}$/.test(fantrax) ? Number(fantrax.replace("mlb:", "")) : undefined) : undefined);

/** Who owns whom right now: MLB player id -> team id. From Fantrax until the league is switched over, then from our own rosters. */
export const loadOwners = cache(async (year: number): Promise<Map<number, number>> => {
  if ((await loadConfig())?.live) return loadOwned(supabase);
  const rows = await must<{ player_id: string; franchise_id: number }[]>(supabase.from("rosters").select("player_id, franchise_id").eq("year", year).limit(1000));
  return new Map(rows.flatMap((r) => { const id = mlbId(r.player_id); return id ? [[id, r.franchise_id] as const] : []; }));
});

/** Fantrax's photos of the players on our teams. */
export const loadHeadshots = cache(async (year: number): Promise<Map<number, string>> => {
  const rows = await must<{ player_id: string; headshot_url: string }[]>(supabase.from("rosters").select("player_id, headshot_url").eq("year", year).not("headshot_url", "is", null).limit(1000));
  return new Map(rows.flatMap((r) => { const id = mlbId(r.player_id); return id ? [[id, r.headshot_url] as const] : []; }));
});

export const loadPlayer = cache(async (id: number): Promise<Player | null> =>
  (await must<Player[]>(supabase.from("players").select(PLAYER_COLUMNS).eq("id", id)))[0] ?? null);

const plain = (s: string) => s.normalize("NFKD").replace(/\b(jr|sr|ii|iii|iv)\b\.?/gi, "").replace(/[^a-z]/gi, "").toLowerCase();

export type Stint = { slug: string; team: string; look: Look; from: number; to: number };
export type Move = { id: number; at: string; type: string; to: string | null; from: string | null };
export type LeagueStory = { picks: Pick[]; stints: Stint[]; moves: Move[]; firstRoster: number };

/** What he's done in our league: who drafted him, who finished each season with him, and his moves on record. Newest first. */
export async function loadLeagueStory(h: History, id: number, name: string): Promise<LeagueStory> {
  const live = (await loadConfig())?.live, mine = [...Object.keys(FANTRAX).filter((f) => FANTRAX[f].mlb_id === id), String(id)];
  let q = supabase.from("transactions").select("*").in("player_id", mine).in("type", ["claim", "drop", "trade"]);
  if (!live) q = q.not("fantrax_set_id", "like", "site:%");
  const [picks, moves] = await Promise.all([loadAllPicks(h), must<Transaction[]>(q.order("occurred_at", { ascending: false }).order("id"))]);

  const rosters = finished as unknown as Record<string, Record<string, [string, number | null][]>>;
  const years = Object.keys(rosters).map(Number).sort(), stints: Stint[] = [], key = plain(name);
  for (const year of years) {
    const slug = Object.keys(rosters[year]).find((s) => rosters[year][s].some(([n, mlb]) => (mlb ? mlb === id : plain(n) === key)));
    const f = slug && h.franchises.find((x) => x.slug === slug);
    if (!f) continue;
    const last = stints.at(-1), team = h.teamSeason.get(`${year}:${f.id}`)?.team_name ?? f.name, look = teamLook(f.slug, year);
    if (last?.slug === slug && last.to === year - 1) Object.assign(last, { to: year, team, look }); else stints.push({ slug: f.slug, team, look, from: year, to: year });
  }
  const called = (f: number | null) => (f ? h.franchiseById.get(f)?.name ?? null : null);
  return {
    picks: picks.filter((p) => p.out?.id === id).reverse(), stints: stints.reverse(), firstRoster: years[0],
    moves: moves.filter((m) => m.occurred_at).map((m) => ({ id: m.id, at: m.occurred_at!, type: m.type, to: called(m.franchise_id), from: called(m.from_franchise_id) })),
  };
}
