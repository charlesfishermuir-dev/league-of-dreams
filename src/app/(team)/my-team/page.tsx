import Link from "next/link";
import { Notice, PlayerName, StatLine } from "@/components/league";
import { Card, SectionTitle, td, th } from "@/components/ui";
import { addDays, CATS, fmtDate, fmtTime, type Game, loadConfig, loadFranchises, loadLineup, must, type Player, slotsFor, today } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { dropPlayer, renameTeam, saveLineup } from "../actions";

type Props = { searchParams: Promise<{ day?: string; drop?: string; done?: string; error?: string }> };
type Line = { player_id: number; bat: Record<string, number> | null; pit: Record<string, number> | null };
type OwnMatchup = { period: number; home_id: number; away_id: number; home_w: number; home_l: number; home_t: number; home_stats: Record<string, number>; away_stats: Record<string, number>; status: string };

export default async function MyTeam({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase, team } = await requireManager();
  const now = today();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? sp.day! : now;
  const [config, lineup, teams, games, lines] = await Promise.all([
    loadConfig(supabase), loadLineup(supabase, team, day), loadFranchises(supabase),
    must<Game[]>(supabase.from("mlb_games").select("*").eq("day", day).order("start_at")),
    must<Line[]>(supabase.from("player_lines").select("player_id, bat, pit").eq("day", day).limit(2000)),
  ]);
  if (!config) return <Card className="p-5">The league isn&apos;t set up yet.</Card>;
  const abbr = new Map((await must<{ team_id: number; team: string }[]>(
    supabase.from("players").select("team_id, team").eq("level", 1).not("team_id", "is", null).limit(1000))).map((t) => [t.team_id, t.team]));

  const log = await must<{ id: number; at: string; action: string; detail: Record<string, unknown> }[]>(
    supabase.from("league_log").select("*").order("id", { ascending: false }).limit(20));
  const names = new Map(teams.map((t) => [t.id, t.name]));
  const periods = await must<{ period: number; label: string; start_date: string; end_date: string }[]>(
    supabase.from("own_periods").select("*").eq("year", config.year).lte("start_date", day).gte("end_date", day));
  const week = periods[0];
  const matchup = week ? (await must<OwnMatchup[]>(supabase.from("own_matchups").select("*").eq("year", config.year).eq("period", week.period)
    .or(`home_id.eq.${team},away_id.eq.${team}`)))[0] : undefined;

  const editable = config.lineups_open && day >= now && day <= addDays(now, 14);
  const gameOf = (p: Player) => games.filter((g) => p.team_id && (g.home_team === p.team_id || g.away_team === p.team_id) && !["Postponed", "Cancelled"].includes(g.detail ?? ""));
  const locked = (p: Player) => day < now || gameOf(p).some((g) => g.state !== "Preview" || (g.start_at && Date.parse(g.start_at) - 60000 <= Date.now()));
  const dropping = lineup.find((l) => String(l.player.id) === sp.drop)?.player;
  const active = lineup.filter((l) => !["BN", "IL"].includes(l.slot));

  const gameText = (p: Player) => {
    const g = gameOf(p);
    if (!g.length) return "No game";
    return g.map((x) => {
      const opp = x.home_team === p.team_id ? `vs ${abbr.get(x.away_team) ?? "?"}` : `@ ${abbr.get(x.home_team) ?? "?"}`;
      const when = x.state === "Live" ? "live" : x.state === "Final" ? "final" : x.start_at
        ? new Date(x.start_at).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }) : "time TBD";
      return `${opp} ${when}`;
    }).join(", ");
  };
  const lineText = (p: Player) => lines.filter((l) => l.player_id === p.id).flatMap((l) => {
    const b = l.bat && `${l.bat.H ?? 0}-${l.bat.AB ?? 0}${["R", "HR", "RBI", "SB"].filter((k) => l.bat![k]).map((k) => `, ${l.bat![k]} ${k}`).join("")}`;
    const q = l.pit && `${Math.floor((l.pit.OUTS ?? 0) / 3)}.${(l.pit.OUTS ?? 0) % 3} IP, ${l.pit.ER ?? 0} ER, ${l.pit.K ?? 0} K${["W", "L", "SV"].filter((k) => l.pit![k]).map((k) => `, ${k}`).join("")}`;
    return p.hitter ? [b, p.positions.includes("SP") ? q : null] : [q];
  }).filter(Boolean).join(" · ");

  const groups = [
    { title: "Starting lineup", rows: active },
    { title: "Bench", rows: lineup.filter((l) => l.slot === "BN") },
    { title: "Injured list", rows: lineup.filter((l) => l.slot === "IL") },
  ];

  return (
    <>
      <Notice sp={sp} />
      {dropping && (
        <Card className="mb-4 border-red/60 p-4">
          <p className="font-semibold">Drop {dropping.name}?</p>
          <p className="mt-1 text-sm text-mute">Any team can pick him up right away. If his game has started, today&apos;s stats still count for you.</p>
          <form action={dropPlayer} className="mt-3 flex gap-2">
            <input type="hidden" name="player" value={dropping.id} />
            <button className="btn">Drop him</button>
            <Link href="/my-team" className="btn-quiet">Keep him</Link>
          </form>
        </Card>
      )}

      {matchup && (
        <>
          <SectionTitle kicker={week.label}>This week&apos;s matchup</SectionTitle>
          <Card className="table-scroll">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-line">
                <tr><th className={th}>Team</th><th className={`${th} text-right`}>Score</th>{CATS.map((c) => <th key={c} className={`${th} text-right`}>{c}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[{ id: matchup.home_id, s: matchup.home_stats, w: matchup.home_w }, { id: matchup.away_id, s: matchup.away_stats, w: matchup.home_l }].map((x) => (
                  <tr key={x.id} className={x.id === team ? "font-semibold" : "text-mute"}>
                    <td className={td}>{names.get(x.id)}</td>
                    <td className={`${td} text-right font-display text-lg font-bold num`}>{matchup.status === "upcoming" ? "–" : x.w}</td>
                    {CATS.map((c) => <td key={c} className={`${td} text-right num`}>{x.s[c] === undefined ? "–" : ["AVG", "OPS"].includes(c) ? x.s[c].toFixed(3).replace(/^0/, "") : ["ERA", "WHIP"].includes(c) ? x.s[c].toFixed(2) : x.s[c]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <SectionTitle kicker={day === now ? "Today" : day < now ? "Past" : "Upcoming"}>{fmtDate(day, { weekday: "long", month: "long", day: "numeric" })}</SectionTitle>
      <nav className="mb-3 flex flex-wrap gap-1.5 text-sm font-semibold" aria-label="Day">
        {[-1, 0, 1, 2, 3, 4, 5, 6].map((n) => addDays(day < now ? day : now, n)).map((d) => (
          <Link key={d} prefetch={false} href={`/my-team?day=${d}`} className={`rounded-full px-3 py-1 ${d === day ? "bg-red text-white" : "bg-navy-800 text-mute hover:text-chalk"}`}>
            {d === now ? "Today" : fmtDate(d, { weekday: "short", month: "numeric", day: "numeric" })}
          </Link>
        ))}
        {day !== now && <Link href="/my-team" className="px-2 py-1 text-mute hover:text-chalk">Back to today</Link>}
      </nav>
      {!config.lineups_open && <p className="mb-3 text-sm text-mute">Lineups aren&apos;t open yet. The commissioner opens them before the season.</p>}

      <form action={saveLineup}>
        <input type="hidden" name="day" value={day} />
        {groups.map((g) => g.rows.length > 0 && (
          <Card key={g.title} className="mb-3">
            <p className="border-b border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">{g.title} · {g.rows.length}</p>
            <ul className="divide-y divide-line/60">
              {g.rows.map(({ slot, player: p }) => {
                const lock = locked(p);
                const options = [...new Set([...slotsFor(p), slot])];
                return (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                    {editable && !lock ? (
                      <select name={`slot:${p.id}`} defaultValue={slot} aria-label={`Slot for ${p.name}`} className="w-[4.75rem] shrink-0 rounded border border-line bg-ink px-1.5 py-1.5 text-base font-semibold">
                        {options.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    ) : (
                      <span className="w-[4.75rem] shrink-0 px-1.5 font-display font-semibold text-mute">{slot}{editable && lock && <span title="Locked: his game has started"> 🔒</span>}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <PlayerName p={p} />
                      <span className="block text-xs text-mute">{gameText(p)}{lineText(p) && <span className="text-chalk num"> · {lineText(p)}</span>}</span>
                    </span>
                    <span className="hidden max-w-[45%] text-right md:block"><StatLine p={p} /></span>
                    {config.claims_open && day >= now && <Link prefetch={false} href={`/my-team?drop=${p.id}`} className="shrink-0 px-1 text-sm text-mute hover:text-red" aria-label={`Drop ${p.name}`}>Drop</Link>}
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
        {editable && (
          <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-navy-900 p-3">
            <button className="btn">Save lineup</button>
            <p className="text-xs text-mute">This lineup stays in place on later days, except days you&apos;ve already set separately.</p>
          </div>
        )}
      </form>

      <details className="mt-8 text-sm">
        <summary className="cursor-pointer text-mute hover:text-chalk">Rename my team</summary>
        <form action={renameTeam} className="mt-2 flex max-w-md gap-2">
          <input name="name" defaultValue={names.get(team)} maxLength={40} required aria-label="Team name" className="field" />
          <button className="btn">Save</button>
        </form>
      </details>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-mute hover:text-chalk">Commissioner log</summary>
        <ul className="mt-2 space-y-1">
          {log.map((l) => <li key={l.id}><span className="text-mute">{fmtTime(l.at)}</span> · {l.action}{typeof l.detail.reason === "string" && `: ${l.detail.reason}`}</li>)}
          {!log.length && <li className="text-mute">Nothing yet.</li>}
        </ul>
      </details>
    </>
  );
}
