import type { SupabaseClient } from "@supabase/supabase-js";
import { must, type Pick, type Player } from "@/lib/league";

export type Trade = {
  id: number; proposer_id: number; partner_id: number; status: string; note: string | null; created_at: string; decided_at: string | null;
  items: { from_id: number; to_id: number | null; player_id: number | null; players: Player | null; pick_assets: Pick | null }[];
};

export const loadTrades = (db: SupabaseClient) => must<Trade[]>(
  db.from("trades").select("*, items:trade_items(from_id, to_id, player_id, players(*), pick_assets(*))").order("id", { ascending: false }).limit(100));
