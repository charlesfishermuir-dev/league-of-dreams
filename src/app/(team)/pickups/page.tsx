import Link from "next/link";
import { DropSelect, Notice, PlayerName, StatLine, statKeys } from "@/components/league";
import { Card, SectionTitle, td, th } from "@/components/ui";
import { addDays, findPlayers, loadConfig, loadFranchises, loadLineup, loadOwned, loadTeamPlayers, must, type Player, PLAYER_COLUMNS, today } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { claimPlayer } from "../actions";

type Props = { searchParams: Promise<{ q?: string; pos?: string; sort?: string; all?: string; add?: string; done?: string; error?: string }> };
const HIT_SORT = ["HR", "R", "RBI", "SB", "AVG", "OPS"];
const PIT_SORT = ["K", "W", "SV", "ERA", "WHIP", "IP"];

export default async function Players({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase, team } = await requireManager();
  const [config, owned, teams] = await Promise.all([loadConfig(supabase), loadOwned(supabase), loadFranchises(supabase)]);
  const pitching = ["SP", "RP"].includes(sp.pos ?? "");
  const sorts = pitching ? PIT_SORT : HIT_SORT;
  const sort = sorts.includes(sp.sort ?? "") ? sp.sort! : sorts[0];
  const list = await findPlayers(supabase, { q: sp.q, pos: sp.pos, sort, owned: sp.all ? undefined : new Set(owned.keys()) });
  const names = new Map(teams.map((t) => [t.id, t.name]));

  const addId = Number(sp.add) || 0;
  const adding = addId && !owned.has(addId) ? (await must<Player[]>(supabase.from("players").select(PLAYER_COLUMNS).eq("id", addId)))[0] : undefined;
  const mine = adding ? await loadTeamPlayers(supabase, team) : [];
  const inIl = new Set(adding ? (await loadLineup(supabase, team, addDays(today(), 1))).filter((l) => l.slot === "IL").map((l) => l.player.id) : []);
  const link = (o: Record<string, string>) => `/pickups?${new URLSearchParams({ q: sp.q ?? "", pos: sp.pos ?? "", sort, all: sp.all ?? "", ...o })}`;

  return (
    <>
      <Notice sp={sp} />
      {adding && (
        <Card className="mb-6 border-gold/50 p-4">
          <p className="font-semibold">Add {adding.name}</p>
          <p className="mb-3"><StatLine p={adding} /></p>
          <form action={claimPlayer} className="max-w-md space-y-3">
            <input type="hidden" name="add" value={adding.id} />
            <DropSelect players={mine} inIl={inIl} label={`Drop someone? (${mine.length - inIl.size} of ${config?.max_roster} roster spots used, plus ${inIl.size} on the IL)`} />
            <div className="flex gap-2"><button className="btn">Add him</button><Link href="/pickups" className="btn-quiet">Cancel</Link></div>
          </form>
        </Card>
      )}
      <SectionTitle kicker={sp.all ? "Everyone" : "Free agents"}>Pickups</SectionTitle>
      <p className="mb-3 text-sm text-mute">
        {config?.claims_open ? `First come, first served, up to ${config.max_weekly_claims} pickups a week (resets Monday). If his game has started, he joins you tomorrow.` : "Pickups are closed right now. You can still look around."}
      </p>
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/pickups">
        <label className="grow text-sm sm:max-w-xs"><span className="mb-1 block font-semibold">Name</span><input name="q" defaultValue={sp.q} className="field" placeholder="Search, minors too" /></label>
        <label className="text-sm"><span className="mb-1 block font-semibold">Position</span>
          <select name="pos" defaultValue={sp.pos ?? "UT"} className="field">{["UT", "C", "1B", "2B", "3B", "SS", "OF", "SP", "RP"].map((p) => <option key={p} value={p}>{p === "UT" ? "All hitters" : p}</option>)}<option value="">Everyone</option></select>
        </label>
        <label className="flex items-center gap-2 py-2.5 text-sm"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} /> Show owned</label>
        <button className="btn">Search</button>
      </form>
      <Card className="table-scroll">
        <table className="w-full min-w-[620px] text-sm">
          <thead className="border-b border-line">
            <tr>
              <th className={th}>Player</th>
              {sorts.map((s) => <th key={s} className={`${th} text-right`}><Link prefetch={false} href={link({ sort: s })} className={s === sort ? "text-chalk underline" : "hover:text-chalk"}>{s}</Link></th>)}
              <th className={th}><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {list.map((p) => (
              <tr key={p.id}>
                <td className={`${td} max-w-[240px]`}><PlayerName p={p} /></td>
                {sorts.map((s) => <td key={s} className={`${td} text-right num ${s === sort ? "font-semibold" : "text-mute"}`}>{(statKeys(p).includes(s) && p.stats[s]) || "–"}</td>)}
                <td className={`${td} text-right`}>
                  {owned.has(p.id) ? <span className="text-xs text-mute">{names.get(owned.get(p.id)!)}</span>
                    : config?.claims_open ? <Link prefetch={false} href={link({ add: String(p.id) })} className="font-semibold text-red hover:underline" aria-label={`Add ${p.name}`}>Add</Link> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p className="p-5 text-center text-mute">No players match. Try part of the last name.</p>}
      </Card>
    </>
  );
}
