import type { History } from "./history";
import { loadConfig } from "./league";
import type { Transaction } from "./live";
import { playerHref } from "./player-href";
import { mlbId } from "./players";
import { supabase } from "./supabase";
import { teamLook, type Look } from "./teams";

/** `key` is how the list of moves names him: a player's id, or "pick:…". `id` is his MLB id. */
export type Asset = { key: string; id?: number; name: string; note: string | null; pick: boolean; href?: string };
export type Trade = { id: string; at: string | null; pieces: number; sides: { id: number; slug: string; team: string; look: Look; got: Asset[] }[] };

/** "2030 Round 4 (Sun Zoo Gorillas) pick" becomes "2030 round 4 pick", with whose it was first when that isn't the team sending it. */
function asset(t: Transaction, sender: string | undefined, receiver: string): Asset {
  const future = /^(\d{4}) Round (\d+) \((.+)\) pick$/.exec(t.player_name), made = /^(\d{4}) Round (\d+) Pick (\d+) pick$/.exec(t.player_name);
  const key = t.player_id ?? t.player_name;
  if (future) return { key, name: `${future[1]} round ${future[2]} pick`, note: future[3] === sender ? null : future[3] === receiver ? "their own pick back" : `first owned by ${future[3]}`, pick: true };
  if (made) return { key, name: `${made[1]} round ${made[2]}, pick ${made[3]}`, note: null, pick: true };
  const id = mlbId(t.player_id);
  return { key: t.player_id ?? t.player_name, id, name: t.player_name, note: t.player_positions?.replaceAll(",", ", ") ?? null, pick: false, href: id ? playerHref(id, t.player_name) : undefined };
}

/** Every trade on record for a season, newest first. */
export async function loadTrades(h: History, year: number): Promise<Trade[]> {
  // Trades made here during the trial stay off the public pages until the league is switched over.
  const live = (await loadConfig())?.live;
  let query = supabase.from("transactions").select("*").eq("type", "trade").eq("year", year);
  if (!live) query = query.not("fantrax_set_id", "like", "site:%");
  const { data, error } = await query.order("occurred_at", { ascending: false }).order("id");
  if (error) throw new Error(`Loading trades: ${error.message}`);
  const groups = new Map<string, Transaction[]>();
  for (const t of data as Transaction[]) groups.set(t.fantrax_set_id, [...(groups.get(t.fantrax_set_id) ?? []), t]);
  return [...groups].map(([id, rows]) => {
    const teams = [...new Set(rows.flatMap((r) => [r.franchise_id, r.from_franchise_id]))].filter((x): x is number => x !== null);
    return {
      id, at: rows[0].occurred_at, pieces: rows.length,
      sides: teams.map((team) => {
        const f = h.franchiseById.get(team)!;
        const got = rows.filter((r) => r.franchise_id === team).map((r) => asset(r, r.from_franchise_id ? h.franchiseById.get(r.from_franchise_id)?.name : undefined, f.name));
        return { id: f.id, slug: f.slug, team: f.name, look: teamLook(f.slug), got: got.sort((a, b) => Number(a.pick) - Number(b.pick) || (a.pick ? a.name.localeCompare(b.name) : 0)) };
      }),
    };
  });
}
