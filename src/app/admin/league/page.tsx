import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Go } from "@/components/admin/go";
import { Told } from "@/components/my-team/card";
import { loadTrades, type Trade } from "@/components/trades";
import { addDays, findPlayers, fmtDate, fmtTime, loadConfig, loadFranchises, loadOwned, must, pickLabel, posLabel, SLOTS, today } from "@/lib/league";
import { fmtUpdated, type SyncStatus } from "@/lib/live";
import { playerHref } from "@/lib/player-href";
import { requireAdmin } from "@/lib/supabase-server";
import { list, paint, teamLook } from "@/lib/teams";
import { createSeason, decideTrade, draftForTeam, finalizeKeepers, forceMove, forceSlot, goLive, runDraft, saveSettings, setManager, setPositions, startNewSeason } from "./actions";

type Props = { searchParams: Promise<{ q?: string; done?: string; error?: string }> };

/** A timestamp as the browser's date-and-time box wants it, in Central time. */
const toCentral = (iso: string | null) => iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).slice(0, 16).replace(" ", "T") : "";
const count = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;
const SWITCHES = [
  ["visible", "My Team pages", "Managers can find them in the menu"], ["lineups_open", "Lineups", "Managers can set who starts"],
  ["claims_open", "Pickups and drops", "Managers can add free agents and drop players"], ["trades_open", "Trades", "Managers can make and answer offers"],
] as const;
const DRAFT: Record<string, string> = { setup: "hasn't started", live: "is on", paused: "is paused", done: "is finished" };

/** Everything the commissioner does during a season. The page opens with whatever needs doing. */
export default async function LeagueAdmin({ searchParams }: Props) {
  const sp = await searchParams, { supabase } = await requireAdmin(), config = await loadConfig(supabase);
  if (!config) return <div className="wide"><div className={a.top}><h1 className="big">Not set up yet</h1><p>The league&apos;s own tables aren&apos;t in the database. Ask Claude to set them up.</p></div></div>;
  const [teams, managers, trades, saved, rooms, periods, status, owned, log, board, won] = await Promise.all([
    loadFranchises(supabase),
    must<{ email: string; franchise_id: number }[]>(supabase.from("team_managers").select("*").order("email")),
    loadTrades(supabase),
    must<{ franchise_id: number }[]>(supabase.from("keeper_lists").select("franchise_id").eq("year", config.year)),
    must<{ status: string; current_pick: number | null; deadline_at: string | null; hours_per_pick: number }[]>(supabase.from("draft_room").select("*").eq("year", config.year)),
    must<{ period: number; start_date: string; end_date: string; label: string }[]>(supabase.from("own_periods").select("*").eq("year", config.year).order("period")),
    must<SyncStatus[]>(supabase.from("sync_status").select("*").eq("dataset", "own_scoring")),
    loadOwned(supabase),
    must<{ id: number; at: string; action: string; detail: Record<string, unknown> }[]>(supabase.from("league_log").select("*").order("id", { ascending: false }).limit(12)),
    must<{ pick: number; franchise_id: number; skipped: boolean }[]>(supabase.from("draft_picks").select("pick, franchise_id, skipped").eq("year", config.year).is("player", null).order("pick")),
    must<{ franchise_id: number }[]>(supabase.from("own_standings").select("franchise_id").eq("year", config.year).eq("finish", "champion")),
  ]);
  const names = new Map(teams.map((t) => [t.id, t.name])), look = (id: number) => paint(teamLook(teams.find((t) => t.id === id)?.slug ?? ""));
  const waiting = trades.filter((t) => t.status === "accepted").reverse(), room = rooms[0], drafting = room?.status === "live" || room?.status === "paused";
  const noManager = teams.filter((t) => !managers.some((m) => m.franchise_id === t.id)), noKeepers = teams.filter((t) => !saved.some((s) => s.franchise_id === t.id));
  const found = sp.q ? await findPlayers(supabase, { q: sp.q, limit: 8 }) : [], begun = !!periods[0] && periods[0].start_date <= today(), score = status[0];
  // Every pick that can be made now: the one on the clock, then the ones missed when time ran out.
  const missed = board.filter((b) => b.skipped), can = room?.status === "live" ? [...board.filter((b) => b.pick === room.current_pick), ...missed] : [];
  // The next season can start once there's a champion and MLB's scoring changes no longer count.
  const settles = config.live && won[0] && periods.length ? addDays(periods.at(-1)!.end_date, 8) : null, over = !!settles && settles <= today(), next = config.year + 1;
  const each = (l: typeof teams) => list(l.map((t) => t.name));

  const checks = [
    ...(over ? [{ ok: false, label: "New season", yes: "", no: `The ${config.year} season is over. Start ${next} when you're ready.`, go: "#next" }] : []),
    { ok: new Set(owned.values()).size === 12, label: "Rosters", yes: "All 12 teams have their players.", no: "Some teams have no players yet. Ask Claude to copy the rosters over from Fantrax." },
    { ok: !noManager.length, label: "Managers", yes: "Every team has a manager's email.", no: `No email yet for ${each(noManager)}.`, go: "#managers" },
    { ok: periods.length > 0, label: "Schedule", yes: periods[0] && `Opening Day is ${fmtDate(periods[0].start_date)}.`, no: "Not made yet.", go: "#schedule" },
    ...(config.keepers_final ? [] : [{ ok: !!config.keeper_deadline, label: "Keeper deadline", yes: config.keeper_deadline && fmtTime(config.keeper_deadline), no: "Not set. Managers don't know when their lists are due.", go: "#open" }]),
    { ok: config.keepers_final, label: "Keepers", yes: "Final.", no: noKeepers.length ? `${12 - noKeepers.length} of 12 teams have saved a list.` : "Every team has saved a list. You can make them final.", go: "#keepers" },
    { ok: room?.status === "done", label: "Draft", yes: "Finished.", no: `The draft ${DRAFT[room?.status ?? "setup"]}.`, go: "#draft" },
    { ok: !!score?.ok, label: "Scoring", yes: `Working. It last ran ${fmtUpdated(score?.last_success)}.`, no: score ? "The last run failed. Ask Claude to look at it." : "It hasn't run yet. Ask Claude to start it." },
    { ok: config.live, label: "Switch over", yes: "This site runs the league.", no: "Fantrax is still the real league. Do this last.", go: "#switch" },
  ].sort((x, y) => Number(x.ok) - Number(y.ok)), left = checks.filter((c) => !c.ok).length;
  const title = waiting.length ? `${count(waiting.length, "trade")} to approve` : room?.status === "live" ? (room.current_pick ? `Pick ${room.current_pick} is on the clock` : `${count(missed.length, "missed pick")} to come`) : room?.status === "paused" ? "The draft is paused" : over ? `The ${config.year} season is over` : left ? `${count(left, "thing")} left to do` : "Everything is running";

  return (
    <div className="wide">
      <Told sp={sp} />
      <div className={a.top}>
        <h1 className="big">{title}</h1>
        <p>{config.live ? `This site runs the ${config.year} season. Fantrax is off.` : `Practice mode for ${config.year}. Managers can try everything, nothing counts yet, and Fantrax is still the real league.`}</p>
      </div>

      {waiting.length > 0 && (
        <section className={a.sec} id="trades" aria-label="Trades to approve">
          <p>Both teams have agreed. Nothing moves until you approve it.</p>
          {waiting.map((t) => <Deal key={t.id} t={t} names={names} look={look} />)}
        </section>
      )}

      <section className={a.sec}>
        <h2 className="big">Checklist</h2>
        <ul className={`${a.rows} ${a.todo}`}>
          {checks.map((c) => <li key={c.label} data-open={!c.ok || undefined}><span>{c.ok ? "Done" : "To do"}</span><div><b>{c.label}</b><small>{c.ok ? c.yes : c.no}</small></div>{!c.ok && c.go && <a href={c.go} aria-label={`Go to ${c.label.toLowerCase()}`}>Go</a>}</li>)}
        </ul>
      </section>

      <section className={a.sec} id="open">
        <h2 className="big">What&apos;s open</h2>
        <p>Ticked means managers can use it now. Press Save when you&apos;re done.</p>
        <form action={saveSettings} className={a.form}>
          <div className={a.switches}>{SWITCHES.map(([k, label, what]) => <label key={k}><input type="checkbox" name={k} defaultChecked={config[k]} /><span>{label}<small>{what}</small></span></label>)}</div>
          <label>Keeper deadline<small>Central time. Lists lock then.</small><input type="datetime-local" name="keeper_deadline" defaultValue={toCentral(config.keeper_deadline)} /></label>
          <label>Trade deadline<small>Central time. Leave it empty for none.</small><input type="datetime-local" name="trade_deadline" defaultValue={toCentral(config.trade_deadline)} /></label>
          <Go className={a.go}>Save</Go>
        </form>
      </section>

      <section className={a.sec} id="managers">
        <h2 className="big">Managers</h2>
        <p>Adding an email here gives that person the team. <b>They can&apos;t sign in until their login is made too,</b> so tell Claude after you add someone. Only you can see these emails.</p>
        <ul className={a.teams}>
          {[...noManager, ...teams.filter((t) => !noManager.includes(t))].map((t) => {
            const own = managers.filter((m) => m.franchise_id === t.id);
            const add = <form action={setManager} className={a.inline}><input type="hidden" name="team" value={t.id} /><input name="email" type="email" required autoComplete="off" placeholder="Email address" aria-label={`Email address for ${t.name}`} /><Go className={a.go}>Add</Go></form>;
            return (
              <li key={t.id} style={look(t.id)}>
                <h3 className="big">{t.name}</h3>
                {own.map((m) => (
                  <div key={m.email} className={a.person}><span>{m.email}</span>
                    <details className={a.more}><summary aria-label={`Remove ${m.email}`}>Remove</summary><form action={setManager}><input type="hidden" name="email" value={m.email} /><Go className={a.plain}>Yes, take the team away</Go></form></details>
                  </div>
                ))}
                {own.length ? <details className={a.more}><summary>Add a second person</summary>{add}</details> : add}
              </li>
            );
          })}
        </ul>
      </section>

      <section className={a.sec} id="keepers">
        <h2 className="big">Keepers</h2>
        {config.keepers_final ? <p>They&apos;re final. Everyone who wasn&apos;t kept is a free agent.</p> : (
          <>
            <p>{12 - noKeepers.length} of 12 teams have saved a list. Each team can keep up to {config.max_keepers}. Teams in color are in.</p>
            <ul className={a.chips}>{teams.map((t) => { const no = noKeepers.includes(t); return <li key={t.id} style={no ? undefined : look(t.id)} data-not={no || undefined}>{t.name}<span className="sr-only">{no ? ", not saved" : ", saved"}</span></li>; })}</ul>
            <details className={a.more}>
              <summary>Make keepers final</summary>
              <p>Every player who isn&apos;t on a keeper list becomes a free agent. <b>This can&apos;t be undone.</b>{noKeepers.length > 0 && " It won't work until all 12 teams have saved."}</p>
              <form action={finalizeKeepers} className={a.form}><label>Type FINAL<input name="confirm" autoComplete="off" required /></label><Go className={a.go}>Make them final</Go></form>
            </details>
          </>
        )}
      </section>

      <section className={a.sec} id="draft">
        <h2 className="big">Draft</h2>
        <p>{room?.status === "live" ? room.current_pick ? <>It&apos;s on, at pick {room.current_pick}{room.deadline_at && <>, which runs until {fmtTime(room.deadline_at)}</>}. If time runs out, the next team is up.</> : <>Everyone has had a turn. It ends when the missed picks are in. Pickups stay closed until then.</> : <>The draft {DRAFT[room?.status ?? "setup"]}.</>} {!drafting && room?.status !== "done" && !config.keepers_final && "Keepers have to be final first."}</p>
        {drafting && missed.length > 0 && <p><b>Missed picks: {list(missed.map((b) => `${b.pick} (${names.get(b.franchise_id)})`))}.</b> They can make them at any time while the draft is on, or you can do it for them under <a href="#fix">Fix something</a>.</p>}
        <Link href="/draft-room" className={a.link}>Open the draft room</Link>
        <form action={runDraft} className={a.form}>
          {(!room || room.status === "setup") && <><label className={a.short}>Hours per pick<input name="hours" type="number" min="0.1" step="any" defaultValue={room?.hours_per_pick ?? 12} /></label><Go name="op" value="start" className={a.go}>Start the draft</Go></>}
          {room?.status === "live" && <><Go name="op" value="pause" className={a.go}>Pause</Go>{room.current_pick && <Go name="op" value="skip" className={a.plain}>Go to the next team</Go>}</>}
          {room?.status === "paused" && <Go name="op" value="resume" className={a.go}>Resume</Go>}
          {/* Once the season is on, taking back a pick would drop a player and close pickups for everyone. */}
          {room && room.status !== "setup" && !(room.status === "done" && begun) && <Go name="op" value="undo" className={a.plain}>Undo the last pick</Go>}
        </form>
        {room?.status === "live" && !room.current_pick && (
          <details className={a.more}><summary>End the draft without them</summary><p>The teams with missed picks lose them, and pickups open again.</p><form action={runDraft}><Go name="op" value="finish" className={a.plain}>Yes, end the draft</Go></form></details>
        )}
      </section>

      <section className={a.sec} id="schedule">
        <h2 className="big">Schedule</h2>
        <p>{periods.length > 0 ? <><b>{count(periods.length, "week")}, from {fmtDate(periods[0].start_date)} to {fmtDate(periods.at(-1)!.end_date)}.</b> Everyone plays everyone twice, then two playoff weeks.</> : "A long week 1, two weeks for the All-Star break, everyone plays everyone twice, then two playoff weeks. Opponents are drawn at random."}</p>
        {periods.length ? <details className={a.more}><summary>Replace the schedule</summary><p>This throws away every matchup set now and draws new opponents at random. <b>The schedule you approved would be gone.</b></p><Season year={config.year} again /></details> : <Season year={config.year} />}
      </section>

      <section className={a.sec} id="fix">
        <h2 className="big">Fix something</h2>
        <p>Find a player to move him, fix a past lineup, add a position{room?.status === "live" && ", or draft him for a team that's up or missed its pick"}. Every fix goes in the league log.</p>
        <form action="/admin/league#fix" className={a.form} role="search"><label>Player<input name="q" type="search" defaultValue={sp.q} autoComplete="off" /></label><Go className={a.go}>Find</Go></form>
        {found.length > 0 && (
          <ul className={a.rows}>
            {found.map((p) => {
              const own = owned.get(p.id);
              return (
                <li key={p.id} className={a.player}>
                  <h3><Link href={playerHref(p.id, p.name)} prefetch={false}>{p.name}</Link></h3>
                  <p>{p.team ?? "No team"} {posLabel(p).replaceAll(",", "/")}{p.level > 1 && ", minors"}{p.on_il && ", injured"}. {own ? names.get(own) : "Free agent"}.</p>
                  <div className={a.jobs}>
                    {can.length > 0 && !own && <form action={draftForTeam} className={a.inline}><input type="hidden" name="player" value={p.id} />
                      {can.length === 1 ? <input type="hidden" name="pick" value={can[0].pick} /> : <select name="pick" aria-label="Which pick" defaultValue="" required><option value="" disabled>Which pick</option>{can.map((b) => <option key={b.pick} value={b.pick}>{b.pick}, {names.get(b.franchise_id)}</option>)}</select>}
                      <Go className={a.go}>{can.length === 1 ? `Draft him with pick ${can[0].pick}` : "Draft him"}</Go></form>}
                    <details className={a.more}><summary>Move him</summary>
                      <form action={forceMove} className={a.form}><input type="hidden" name="player" value={p.id} />
                        <label>To<select name="team" defaultValue="" required><option value="" disabled>Choose</option>{own && <option value="0">Free agents</option>}{teams.filter((t) => t.id !== own).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                        <label>Reason<input name="reason" required autoComplete="off" /></label><Go className={a.go}>Move</Go></form>
                    </details>
                    {own && <details className={a.more}><summary>Fix his lineup spot</summary>
                      <form action={forceSlot} className={a.form}><input type="hidden" name="player" value={p.id} /><input type="hidden" name="team" value={own} />
                        <label>Day<input type="date" name="day" required defaultValue={today()} /></label>
                        <label className={a.short}>Spot<select name="slot">{SLOTS.map((s) => <option key={s} value={s}>{s === "BN" ? "Bench" : s === "IL" ? "Injured list" : s}</option>)}</select></label>
                        <label>Reason<input name="reason" required autoComplete="off" /></label><Go className={a.go}>Fix it</Go></form>
                    </details>}
                    <details className={a.more}><summary>Add a position</summary>
                      <form action={setPositions}><input type="hidden" name="player" value={p.id} />
                        <p>On top of the ones he has earned.</p>
                        <div className={a.boxes}>{["C", "1B", "2B", "3B", "SS", "OF", "SP", "RP"].map((x) => <label key={x}><input type="checkbox" name="position" value={x} defaultChecked={p.extra_positions.includes(x)} />{x}</label>)}</div>
                        <Go className={a.go}>Save positions</Go></form>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {sp.q && !found.length && <p>No player matches &quot;{sp.q}&quot;.</p>}
      </section>

      {config.live && (
        <section className={a.sec} id="next">
          <h2 className="big">Start the {next} season</h2>
          {!over ? <p>{settles ? <>{names.get(won[0].franchise_id)} won it. Official scoring changes still count for a week, so you can start {next} from {fmtDate(settles)}.</> : <>You can do this after the {config.year} championship is decided.</>}</p> : <>
            <p>This moves the league on to {next}. Every result, roster, trade and pick from {config.year} stays in the history, and every team keeps its players until keepers are final.</p>
            <details className={a.more}>
              <summary>Start {next}</summary>
              <ul className={a.points}>
                <li>Keepers, the draft and the schedule start fresh for {next}.</li>
                <li>Lineups and pickups close until you open them. Trading stays {config.trades_open ? "open" : "closed"}, with no deadline until you set one.</li>
                <li>Trade offers nobody answered are withdrawn.</li>
                <li>Teams can trade picks through the {next + 4} draft.</li>
              </ul>
              <p><b>There&apos;s no button to go back.</b></p>
              <form action={startNewSeason} className={a.form}><input type="hidden" name="year" value={next} /><label>Type {next}<input name="confirm" autoComplete="off" inputMode="numeric" required /></label><Go className={a.go}>Start {next}</Go></form>
            </details>
          </>}
        </section>
      )}

      {/* Fantrax only ever had the seasons before the switch, so there's nothing to go back to after the first one here. */}
      {(!config.live || config.year === 2027) && <section className={a.sec} id="switch">
        <h2 className="big">{config.live ? "Back to Fantrax" : "Switch over"}</h2>
        <p>{config.live ? "This stops our scoring from updating the public pages and lets Fantrax update them again."
          : "This makes the site the real league. The public pages use our rosters and scoring, and updates from Fantrax stop. The front page moves to the new season two weeks before Opening Day."}</p>
        <details className={a.more}>
          <summary>{config.live ? "Switch back to Fantrax" : "Switch over from Fantrax"}</summary>
          {!config.live && <p><b>Ask Claude first.</b> The practice moves have to be cleared out and a backup taken before you do this.</p>}
          <form action={goLive} className={a.form}><input type="hidden" name="on" value={config.live ? "0" : "1"} /><label>Type SWITCH<input name="confirm" autoComplete="off" required /></label><Go className={a.go}>{config.live ? "Switch back" : "Switch over"}</Go></form>
        </details>
      </section>}

      <section className={a.sec}>
        <h2 className="big">League log</h2>
        <p>Every manager can look this up. The last 12 entries.</p>
        <ul className={`${a.rows} ${a.log}`}>
          {log.map((l) => <li key={l.id}><time dateTime={l.at}>{fmtTime(l.at)}</time><span>{l.action}{typeof l.detail.reason === "string" && `: ${l.detail.reason}`}</span></li>)}
          {!log.length && <li>Nothing yet.</li>}
        </ul>
      </section>
    </div>
  );
}

function Season({ year, again }: { year: number; again?: boolean }) {
  return (
    <form action={createSeason} className={a.form}>
      <label>Opening Day<input type="date" name="opening" required defaultValue={year === 2027 ? "2027-03-24" : ""} /></label>
      <label>Monday of All-Star week<input type="date" name="break" required defaultValue={year === 2027 ? "2027-07-12" : ""} /></label>
      {again && <label>Type REBUILD<input name="confirm" required pattern="REBUILD" title="Type REBUILD in capitals" autoComplete="off" /></label>}
      <Go className={again ? a.plain : a.go}>{again ? "Replace it" : "Make the schedule"}</Go>
    </form>
  );
}

/** An agreed trade: each half is the color of the team getting what's listed. */
function Deal({ t, names, look }: { t: Trade; names: Map<number, string>; look: (id: number) => React.CSSProperties }) {
  const item = (i: Trade["items"][number]) => i.players ? <>{i.players.name} <small>{i.players.team ?? "No team"} {posLabel(i.players).replaceAll(",", "/")}</small></> : i.pick_assets && pickLabel({ ...i.pick_assets, owner_id: i.from_id }, names);
  const drops = t.items.filter((i) => i.to_id === null);
  return (
    <article className={a.deal}>
      <div>{[t.proposer_id, t.partner_id].map((id) => <section key={id} style={look(id)}><h3 className="big">{names.get(id)} get</h3><ul>{t.items.filter((i) => i.to_id === id).map((i, n) => <li key={n}>{item(i)}</li>)}</ul></section>)}</div>
      {drops.length > 0 && <p>To make room, {list(drops.map((d) => `${names.get(d.from_id)} drop ${d.players?.name}`))}.</p>}
      {t.note && <p>Their note: &quot;{t.note}&quot;</p>}
      <form action={decideTrade}><input type="hidden" name="trade" value={t.id} /><Go name="decision" value="approve" className={a.go}>Approve</Go><Go name="decision" value="veto" className={a.plain}>Don&apos;t approve</Go></form>
    </article>
  );
}
