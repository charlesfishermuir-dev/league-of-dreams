import { Notice, PlayerName, StatLine } from "@/components/league";
import { Card, SectionTitle } from "@/components/ui";
import { fmtTime, loadConfig, loadFranchises, loadPicks, loadTeamPlayers, must } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { saveKeepers } from "../actions";

type Props = { searchParams: Promise<{ done?: string; error?: string }> };

export default async function Keepers({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase, team } = await requireManager();
  const [config, players, picks, teams] = await Promise.all([loadConfig(supabase), loadTeamPlayers(supabase, team), loadPicks(supabase, team), loadFranchises(supabase)]);
  if (!config) return <Card className="p-5">The league isn&apos;t set up yet.</Card>;
  const [kept, saved] = await Promise.all([
    must<{ player_id: number }[]>(supabase.from("keepers").select("player_id").eq("year", config.year).eq("franchise_id", team)),
    must<{ franchise_id: number; saved_at: string }[]>(supabase.from("keeper_lists").select("*").eq("year", config.year))]);
  const keep = new Set(kept.map((k) => k.player_id));
  const myPicks = picks.filter((p) => p.year === config.year).length;
  const closed = config.keepers_final || (config.keeper_deadline && Date.parse(config.keeper_deadline) < Date.now());
  const mine = saved.find((s) => s.franchise_id === team);

  return (
    <>
      <Notice sp={sp} />
      <SectionTitle kicker={`${config.year} season`}>Keepers</SectionTitle>
      <p className="mb-3 text-sm text-mute">
        Keep up to {config.max_keepers} players. Everyone else is released when the commissioner makes keepers final.
        You have {myPicks} pick{myPicks === 1 ? "" : "s"} in the {config.year} draft and room for {config.max_roster} players (plus the IL),
        so keeping more than {Math.min(config.max_keepers, Math.max(0, config.max_roster - myPicks))} healthy players means dropping someone when you draft.
        {config.keeper_deadline && <> Deadline: <span className="text-chalk">{fmtTime(config.keeper_deadline)}</span>.</>} Other teams can&apos;t see your list until it&apos;s final.
      </p>
      <p className="mb-3 text-sm">{closed ? "Keepers are closed." : mine ? `Saved ${fmtTime(mine.saved_at)}: ${keep.size} players. You can change it until the deadline.` : "You haven't saved a list yet."}</p>
      <form action={saveKeepers}>
        <Card>
          <ul className="divide-y divide-line/60">
            {players.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-navy-800/60">
                  <input type="checkbox" name="keep" value={p.id} defaultChecked={keep.has(p.id)} disabled={!!closed} className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 flex-1"><PlayerName p={p} /></span>
                  <span className="hidden text-right sm:block"><StatLine p={p} /></span>
                </label>
              </li>
            ))}
          </ul>
        </Card>
        {!closed && <button className="btn mt-4">Save keepers</button>}
      </form>
      <p className="mt-6 text-sm text-mute">
        Still to save: {teams.filter((t) => !saved.some((s) => s.franchise_id === t.id)).map((t) => t.name).join(", ") || "nobody, all lists are in"}.
      </p>
    </>
  );
}
