import type { SupabaseClient } from "@supabase/supabase-js";
import { must, type Pick, pickLabel, posLabel, type Player } from "@/lib/league";

export type Trade = {
  id: number; proposer_id: number; partner_id: number; status: string; note: string | null; created_at: string; decided_at: string | null;
  items: { from_id: number; to_id: number | null; player_id: number | null; players: Player | null; pick_assets: Pick | null }[];
};

export const loadTrades = (db: SupabaseClient) => must<Trade[]>(
  db.from("trades").select("*, items:trade_items(from_id, to_id, player_id, players(*), pick_assets(*))").order("id", { ascending: false }).limit(100));

/** Who gets what, plus anyone dropped to make room. */
export function TradeSummary({ t, names }: { t: Trade; names: Map<number, string> }) {
  const label = (i: Trade["items"][number]) => i.players ? `${i.players.name} (${posLabel(i.players)}, ${i.players.team ?? "no team"})`
    : i.pick_assets ? pickLabel({ ...i.pick_assets, owner_id: i.from_id }, names) : "?";
  const drops = t.items.filter((i) => i.to_id === null);
  return (
    <div className="text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        {[t.proposer_id, t.partner_id].map((id) => (
          <div key={id}>
            <p className="font-semibold">{names.get(id)} gets</p>
            <ul className="list-disc pl-5">{t.items.filter((i) => i.to_id === id).map((i, n) => <li key={n}>{label(i)}</li>)}</ul>
          </div>
        ))}
      </div>
      {drops.length > 0 && <p className="mt-2 text-mute">Also dropped: {drops.map((d) => `${label(d)} by ${names.get(d.from_id)}`).join("; ")}</p>}
      {t.note && <p className="mt-2 text-mute">“{t.note}”</p>}
    </div>
  );
}
