import Link from "next/link";
import { DropSelect, Notice, PlayerName, StatLine } from "@/components/league";
import { AutoRefresh } from "@/components/refresh";
import { Card, SectionTitle } from "@/components/ui";
import { addDays, findPlayers, fmtTime, loadConfig, loadFranchises, loadLineup, loadOwned, loadTeamPlayers, must, type Player, PLAYER_COLUMNS, today } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { changeQueue, draftPlayer } from "../actions";

type Props = { searchParams: Promise<{ q?: string; pos?: string; pick?: string; done?: string; error?: string }> };
export type Room = { year: number; status: string; current_pick: number | null; deadline_at: string | null; hours_per_pick: number };
type Board = { pick: number; round: number; player: string | null; skipped: boolean; franchise_id: number };

export default async function DraftRoom({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase, team } = await requireManager();
  const [config, teams, owned] = await Promise.all([loadConfig(supabase), loadFranchises(supabase), loadOwned(supabase)]);
  if (!config) return <Card className="p-5">The league isn&apos;t set up yet.</Card>;
  const names = new Map(teams.map((t) => [t.id, t.name]));
  const [rooms, board, queueRows] = await Promise.all([
    must<Room[]>(supabase.from("draft_room").select("*").eq("year", config.year)),
    must<Board[]>(supabase.from("draft_picks").select("pick, round, player, skipped, franchise_id").eq("year", config.year).order("pick")),
    must<{ players: Player }[]>(supabase.from("draft_queue").select(`rank, players(${PLAYER_COLUMNS})`).order("rank"))]);
  const room = rooms[0];
  const queue = queueRows.map((r) => r.players);
  const pitcher = ["SP", "RP"].includes(sp.pos ?? "");
  const list = await findPlayers(supabase, { q: sp.q, pos: sp.pos ?? "UT", sort: pitcher ? "K" : "HR", owned: new Set([...owned.keys(), ...queue.map((q) => q.id)]), limit: 40 });

  const live = room?.status === "live";
  const now = board.find((b) => b.pick === room?.current_pick);
  const myTurn = live && now?.franchise_id === team;
  const next = board.filter((b) => !b.player && !b.skipped && b.pick >= (room?.current_pick ?? 1)).slice(0, 8);
  const recent = board.filter((b) => b.player).slice(-6).reverse();
  const overdue = room?.deadline_at && Date.parse(room.deadline_at) < Date.now();
  const pickId = Number(sp.pick) || 0;
  const picking = myTurn && pickId && !owned.has(pickId) ? (await must<Player[]>(supabase.from("players").select(PLAYER_COLUMNS).eq("id", pickId)))[0] : undefined;
  const mine = picking ? await loadTeamPlayers(supabase, team) : [];
  const inIl = new Set(picking ? (await loadLineup(supabase, team, addDays(today(), 1))).filter((l) => l.slot === "IL").map((l) => l.player.id) : []);
  const hidden = queue.map((q) => <input key={q.id} type="hidden" name="queue" value={q.id} />);
  const pickLink = (p: Player) => myTurn && <Link prefetch={false} href={`/draft-room?pick=${p.id}`} className="btn shrink-0 !px-3 !py-1 text-sm">Draft</Link>;

  return (
    <>
      <AutoRefresh seconds={20} />
      <Notice sp={sp} />
      <SectionTitle kicker={`${config.year} draft`}>{!room || room.status === "setup" ? "Hasn't started" : room.status === "done" ? "Draft complete" : room.status === "paused" ? "Paused" : `Round ${now?.round} · Pick ${now?.pick}`}</SectionTitle>
      {live && now && (
        <Card className={`mb-4 p-4 ${myTurn ? "border-gold" : ""}`}>
          <p className="font-display text-2xl font-bold uppercase">{myTurn ? "You're on the clock" : `${names.get(now.franchise_id)} is on the clock`}</p>
          <p className="text-sm text-mute">
            {overdue ? "Time is up. The pick is still open; the first available player in the team's queue is taken automatically." : room.deadline_at && `Until ${fmtTime(room.deadline_at)}. The clock stops overnight, 10 pm to 7 am.`}
          </p>
        </Card>
      )}
      {picking && (
        <Card className="mb-4 border-gold p-4">
          <p className="font-semibold">Draft {picking.name}?</p>
          <p className="mb-3"><StatLine p={picking} /></p>
          <form action={draftPlayer} className="max-w-md space-y-3">
            <input type="hidden" name="player" value={picking.id} />
            <DropSelect players={mine} inIl={inIl} label="Drop someone? (only if your roster is full)" />
            <div className="flex gap-2"><button className="btn">Make the pick</button><Link href="/draft-room" className="btn-quiet">Not yet</Link></div>
          </form>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <p className="border-b border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">Up next</p>
          <ol className="divide-y divide-line/60 text-sm">
            {next.map((b) => <li key={b.pick} className={`flex gap-3 px-3 py-1.5 ${b.franchise_id === team ? "font-semibold text-gold" : ""}`}><span className="w-8 text-mute num">{b.pick}</span>{names.get(b.franchise_id)}</li>)}
          </ol>
          {recent.length > 0 && <p className="border-y border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">Latest picks</p>}
          <ol className="divide-y divide-line/60 text-sm">
            {recent.map((b) => <li key={b.pick} className="flex gap-3 px-3 py-1.5"><span className="w-8 text-mute num">{b.pick}</span><span className="min-w-0 flex-1 truncate">{b.player}</span><span className="truncate text-mute">{names.get(b.franchise_id)}</span></li>)}
          </ol>
          <p className="px-3 py-2 text-sm"><Link href={`/draft/${config.year}`} className="text-red hover:underline">Full draft board →</Link></p>
        </Card>
        <Card>
          <p className="border-b border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">My queue · only you can see this</p>
          <p className="px-3 py-2 text-xs text-mute">If your time runs out, the first available player here is picked for you.</p>
          <form action={changeQueue}>
            {hidden}
            <ol className="divide-y divide-line/60">
              {queue.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  <span className="w-5 text-mute num">{i + 1}</span><span className="min-w-0 flex-1"><PlayerName p={p} /></span>
                  {i > 0 && <button name="op" value={`up:${p.id}`} className="px-2 py-1 text-mute hover:text-chalk" aria-label={`Move ${p.name} up`}>↑</button>}
                  <button name="op" value={`remove:${p.id}`} className="px-2 py-1 text-mute hover:text-red" aria-label={`Remove ${p.name}`}>✕</button>
                  {pickLink(p)}
                </li>
              ))}
            </ol>
          </form>
        </Card>
      </div>

      <SectionTitle kicker="Available">Find a player</SectionTitle>
      <form className="mb-3 flex flex-wrap items-end gap-2" action="/draft-room">
        <label className="grow text-sm sm:max-w-xs"><span className="mb-1 block font-semibold">Name</span><input name="q" defaultValue={sp.q} className="field" placeholder="Search, minors too" /></label>
        <label className="text-sm"><span className="mb-1 block font-semibold">Position</span>
          <select name="pos" defaultValue={sp.pos ?? "UT"} className="field">{["UT", "C", "1B", "2B", "3B", "SS", "OF", "SP", "RP"].map((p) => <option key={p} value={p}>{p === "UT" ? "All hitters" : p}</option>)}<option value="">Everyone</option></select></label>
        <button className="btn">Search</button>
      </form>
      <form action={changeQueue}>
        {hidden}
        <Card>
          <ul className="divide-y divide-line/60">
            {list.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1"><PlayerName p={p} /><StatLine p={p} /></span>
                <button name="op" value={`add:${p.id}`} className="btn-quiet shrink-0 !px-3 !py-1" aria-label={`Add ${p.name} to my queue`}>+ Queue</button>
                {pickLink(p)}
              </li>
            ))}
          </ul>
        </Card>
      </form>
    </>
  );
}
