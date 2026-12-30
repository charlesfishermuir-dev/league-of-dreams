import Link from "next/link";
import { Notice, PlayerName } from "@/components/league";
import { loadTrades, TradeSummary } from "@/components/trades";
import { Card, PageTitle, SectionTitle } from "@/components/ui";
import { findPlayers, fmtDate, fmtTime, loadConfig, loadFranchises, loadOwned, must, SLOTS, today } from "@/lib/league";
import { fmtUpdated, type SyncStatus } from "@/lib/live";
import { requireAdmin } from "@/lib/supabase-server";
import { createSeason, decideTrade, draftForTeam, finalizeKeepers, forceMove, forceSlot, goLive, runDraft, saveSettings, setManager, setPositions } from "./actions";

type Props = { searchParams: Promise<{ q?: string; done?: string; error?: string }> };

/** A timestamp as the browser's date-and-time box wants it, in Central time. */
const toCentral = (iso: string | null) => iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).slice(0, 16).replace(" ", "T") : "";

export default async function LeagueAdmin({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const config = await loadConfig(supabase);
  if (!config) {
    return <><PageTitle>Run the league</PageTitle><Card className="p-5">The league tables aren&apos;t in the database yet. Run <code>scripts/db_migrate.py</code> first (see the README).</Card></>;
  }
  const [teams, managers, trades, saved, rooms, periods, status, owned, log] = await Promise.all([
    loadFranchises(supabase),
    must<{ email: string; franchise_id: number }[]>(supabase.from("team_managers").select("*").order("email")),
    loadTrades(supabase),
    must<{ franchise_id: number }[]>(supabase.from("keeper_lists").select("franchise_id").eq("year", config.year)),
    must<{ status: string; current_pick: number | null; deadline_at: string | null; hours_per_pick: number }[]>(supabase.from("draft_room").select("*").eq("year", config.year)),
    must<{ period: number; start_date: string; end_date: string; label: string }[]>(supabase.from("own_periods").select("*").eq("year", config.year).order("period")),
    must<SyncStatus[]>(supabase.from("sync_status").select("*").eq("dataset", "own_scoring")),
    loadOwned(supabase),
    must<{ id: number; at: string; action: string; detail: Record<string, unknown> }[]>(supabase.from("league_log").select("*").order("id", { ascending: false }).limit(12)),
  ]);
  const names = new Map(teams.map((t) => [t.id, t.name]));
  const waiting = trades.filter((t) => t.status === "accepted").reverse();
  const missingManagers = teams.filter((t) => !managers.some((m) => m.franchise_id === t.id));
  const missingKeepers = teams.filter((t) => !saved.some((s) => s.franchise_id === t.id));
  const room = rooms[0];
  const found = sp.q ? await findPlayers(supabase, { q: sp.q, limit: 8 }) : [];
  const teamSelect = (blank: string) => (
    <select name="team" className="field" aria-label="Team" defaultValue=""><option value="">{blank}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
  );
  const checks = [
    { ok: new Set(owned.values()).size === 12, label: "Rosters copied from Fantrax", todo: "Run scripts/import_rosters.py" },
    { ok: !missingManagers.length, label: "Every team has a manager's email", todo: `Missing: ${missingManagers.map((t) => t.name).join(", ")}` },
    { ok: periods.length > 0, label: "Schedule created", todo: "Below" },
    { ok: !!status[0]?.ok, label: `Scoring is running (${fmtUpdated(status[0]?.last_success)})`, todo: status[0]?.message ?? "Hasn't run yet" },
    { ok: config.keepers_final, label: "Keepers final", todo: `Still to save: ${missingKeepers.map((t) => t.name).join(", ") || "nobody"}` },
    { ok: room?.status === "done", label: "Draft finished", todo: room ? `Draft is ${room.status}` : "Not started" },
  ];

  return (
    <>
      <Notice sp={sp} />
      <PageTitle kicker={`${config.year} season`} sub={config.live ? "This site runs the league. Fantrax is off." : "Trial mode: the public pages still show Fantrax."}>Run the league</PageTitle>

      {waiting.length > 0 && (
        <>
          <SectionTitle kicker="Needs you">Trades to approve</SectionTitle>
          {waiting.map((t) => (
            <Card key={t.id} className="mb-3 border-gold/50 p-4">
              <TradeSummary t={t} names={names} />
              <form action={decideTrade} className="mt-3 flex gap-2">
                <input type="hidden" name="trade" value={t.id} />
                <button name="decision" value="approve" className="btn">Approve</button>
                <button name="decision" value="veto" className="btn-quiet">Don&apos;t approve</button>
              </form>
            </Card>
          ))}
        </>
      )}

      <SectionTitle>Checklist</SectionTitle>
      <Card><ul className="divide-y divide-line/60 text-sm">
        {checks.map((c) => <li key={c.label} className="flex gap-3 px-4 py-2"><span>{c.ok ? "✅" : "⬜"}</span><span>{c.label}{!c.ok && <span className="block text-mute">{c.todo}</span>}</span></li>)}
      </ul></Card>

      <SectionTitle>What&apos;s open</SectionTitle>
      <Card className="p-4">
        <form action={saveSettings} className="space-y-3 text-sm">
          {([["visible", "Show “My Team” in the menu"], ["lineups_open", "Lineups"], ["claims_open", "Pickups and drops"], ["trades_open", "Trades"]] as const).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2"><input type="checkbox" name={k} defaultChecked={config[k]} className="h-4 w-4" /> {label}</label>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="mb-1 block font-semibold">Trade deadline (Central)</span><input type="datetime-local" name="trade_deadline" defaultValue={toCentral(config.trade_deadline)} className="field" /></label>
            <label><span className="mb-1 block font-semibold">Keeper deadline (Central)</span><input type="datetime-local" name="keeper_deadline" defaultValue={toCentral(config.keeper_deadline)} className="field" /></label>
          </div>
          <button className="btn">Save</button>
        </form>
      </Card>

      <SectionTitle>Managers</SectionTitle>
      <Card className="p-4 text-sm">
        <p className="mb-3 text-mute">Each person also needs a sign-in account: <code>scripts/admins.py manager-add email team-slug</code> does both at once.</p>
        <ul className="mb-3 divide-y divide-line/60">
          {managers.map((m) => (
            <li key={m.email} className="flex items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1 truncate">{names.get(m.franchise_id)} <span className="text-mute">· {m.email}</span></span>
              <form action={setManager}><input type="hidden" name="email" value={m.email} /><button className="text-mute hover:text-red">Remove</button></form>
            </li>
          ))}
        </ul>
        <form action={setManager} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input name="email" type="email" required placeholder="email" aria-label="Email" className="field" />{teamSelect("Choose a team")}<button className="btn">Add</button>
        </form>
      </Card>

      <SectionTitle>Schedule</SectionTitle>
      <Card className="p-4 text-sm">
        {periods.length > 0 && <p className="mb-3">{periods[0].label} starts {fmtDate(periods[0].start_date)}. The championship ends {fmtDate(periods.at(-1)!.end_date)}. {periods.length} weeks.</p>}
        <form action={createSeason} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label><span className="mb-1 block font-semibold">MLB opening day</span><input type="date" name="opening" required defaultValue={config.year === 2027 ? "2027-03-24" : ""} className="field" /></label>
          <label><span className="mb-1 block font-semibold">Monday of All-Star week</span><input type="date" name="break" required defaultValue={config.year === 2027 ? "2027-07-12" : ""} className="field" /></label>
          {periods.length > 0 && <label className="sm:order-1 sm:col-span-2"><span className="mb-1 block font-semibold">To replace the schedule, type REBUILD</span><input name="confirm" required pattern="REBUILD" title="Type REBUILD in capitals" autoComplete="off" className="field" /></label>}
          <button className={periods.length ? "btn sm:order-2" : "btn"}>{periods.length ? "Rebuild" : "Create"} schedule</button>
        </form>
        <p className="mt-2 text-mute">Same shape as 2026: a long week 1, a two-week All-Star week, everyone twice, then two playoff weeks. {periods.length ? "Rebuilding throws away every matchup set now and draws new opponents at random." : "Opponents are drawn at random."}</p>
      </Card>

      <SectionTitle>Keepers and draft</SectionTitle>
      <Card className="space-y-4 p-4 text-sm">
        {config.keepers_final ? <p>Keepers are final.</p> : (
          <form action={finalizeKeepers} className="space-y-2">
            <p>{12 - missingKeepers.length} of 12 teams have saved keepers. Making them final releases everyone else and can&apos;t be undone.</p>
            <div className="flex max-w-sm gap-2"><input name="confirm" className="field" placeholder="Type FINAL" aria-label="Type FINAL to confirm" /><button className="btn shrink-0">Make final</button></div>
          </form>
        )}
        <form action={runDraft} className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <p className="w-full">Draft: {room ? `${room.status}${room.current_pick ? `, pick ${room.current_pick}` : ""}` : "not started"}. <Link href="/draft-room" className="text-red hover:underline">Draft room →</Link></p>
          {(!room || room.status === "setup") && <><label>Hours per pick <input name="hours" type="number" min="0.1" step="any" defaultValue={room?.hours_per_pick ?? 12} className="field !w-24" /></label><button name="op" value="start" className="btn">Start draft</button></>}
          {room?.status === "live" && <><button name="op" value="pause" className="btn-quiet">Pause</button><button name="op" value="skip" className="btn-quiet">Skip this pick</button></>}
          {room?.status === "paused" && <button name="op" value="resume" className="btn">Resume</button>}
          {/* Once the season is on, taking back a pick would drop a player and close pickups for everyone. */}
          {room && room.status !== "setup" && !(room.status === "done" && periods[0] && periods[0].start_date <= today()) && <button name="op" value="undo" className="btn-quiet">Undo last pick</button>}
        </form>
      </Card>

      <SectionTitle>Fix something</SectionTitle>
      <Card className="p-4 text-sm">
        <p className="mb-2 text-mute">Find a player to move him, fix a lineup, add a position, or draft him for a team. Everything here is logged for the league to see.</p>
        <form action="/admin/league" className="flex max-w-md gap-2"><input name="q" defaultValue={sp.q} placeholder="Player name" aria-label="Player name" className="field" /><button className="btn-quiet">Find</button></form>
        <ul className="mt-3 divide-y divide-line">
          {found.map((p) => (
            <li key={p.id} className="space-y-3 py-3">
              <div className="flex justify-between gap-3"><PlayerName p={p} /><span className="shrink-0 text-mute">{owned.has(p.id) ? names.get(owned.get(p.id)!) : "Free agent"}</span></div>
              <form action={forceMove} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input type="hidden" name="player" value={p.id} />{teamSelect("Free agents")}<input name="reason" required placeholder="Reason" aria-label="Reason" className="field" /><button className="btn-quiet">Move</button>
              </form>
              {owned.has(p.id) && (
                <form action={forceSlot} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <input type="hidden" name="player" value={p.id} /><input type="hidden" name="team" value={owned.get(p.id)} />
                  <input type="date" name="day" required defaultValue={today()} aria-label="Day" className="field" />
                  <select name="slot" aria-label="Slot" className="field">{SLOTS.map((s) => <option key={s}>{s}</option>)}</select>
                  <input name="reason" required placeholder="Reason" aria-label="Reason" className="field" /><button className="btn-quiet">Fix lineup</button>
                </form>
              )}
              <form action={setPositions} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="player" value={p.id} />
                {["C", "1B", "2B", "3B", "SS", "OF", "SP", "RP"].map((x) => <label key={x} className="flex items-center gap-1"><input type="checkbox" name="position" value={x} defaultChecked={p.extra_positions.includes(x)} />{x}</label>)}
                <button className="btn-quiet">Set extra positions</button>
              </form>
              {room?.status === "live" && !owned.has(p.id) && <form action={draftForTeam}><input type="hidden" name="player" value={p.id} /><button className="btn">Draft him with pick {room.current_pick}</button></form>}
            </li>
          ))}
          {sp.q && !found.length && <li className="py-3 text-mute">No one found.</li>}
        </ul>
      </Card>

      <SectionTitle>{config.live ? "Switch back" : "Switch over"}</SectionTitle>
      <Card className={`p-4 text-sm ${config.live ? "" : "border-gold/50"}`}>
        <p className="mb-3">{config.live
          ? "Stops this site's scoring from updating the public pages and lets the Fantrax sync write to them again."
          : "Makes this the real league: the public pages use our rosters and scoring, and the Fantrax sync stops. The front page moves to the new season two weeks before opening day."}</p>
        <form action={goLive} className="flex max-w-sm gap-2">
          <input type="hidden" name="on" value={config.live ? "0" : "1"} /><input name="confirm" placeholder="Type SWITCH" aria-label="Type SWITCH to confirm" className="field" /><button className="btn shrink-0">{config.live ? "Switch back" : "Switch over"}</button>
        </form>
      </Card>

      <SectionTitle>League log</SectionTitle>
      <Card><ul className="divide-y divide-line/60 text-sm">
        {log.map((l) => <li key={l.id} className="px-4 py-2"><span className="text-mute">{fmtTime(l.at)}</span> · {l.action}{typeof l.detail.reason === "string" && `: ${l.detail.reason}`}</li>)}
        {!log.length && <li className="px-4 py-2 text-mute">Nothing yet.</li>}
      </ul></Card>
    </>
  );
}
