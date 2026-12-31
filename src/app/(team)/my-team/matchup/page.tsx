import { Match } from "@/components/schedule/match";
import { weekName } from "@/components/schedule/week";
import { loadHistory, type Matchup } from "@/lib/history";
import { CATS, loadConfig, must, today } from "@/lib/league";
import type { Period, SyncStatus } from "@/lib/live";
import { requireManager } from "@/lib/supabase-server";

/** The signed-in manager's matchup this week, from our own scoring, so it works in practice mode too. */
export default async function MyMatchup() {
  const { supabase, team } = await requireManager(), config = await loadConfig(supabase), now = today();
  const [h, periods, sync] = await Promise.all([
    loadHistory(), must<Period[]>(supabase.from("own_periods").select("*").eq("year", config?.year ?? 0).order("period")),
    must<SyncStatus[]>(supabase.from("sync_status").select("*").eq("dataset", "own_scoring")),
  ]);
  const p = periods.findLast((x) => x.start_date! <= now) ?? periods[0];
  const games = p ? await must<Matchup[]>(supabase.from("own_matchups").select("*").eq("year", p.year).eq("period", p.period)) : [];
  const m = games.find((x) => x.home_id === team || x.away_id === team);
  if (!m) return <h1 className="big text-5xl sm:text-7xl">{p ? "No matchup this week" : "The new schedule isn't set yet"}</h1>;
  return <Match db={supabase} m={m} h={h} period={p} name={weekName(p, games)} categories={CATS} sync={sync[0]} game={m.id} />;
}
