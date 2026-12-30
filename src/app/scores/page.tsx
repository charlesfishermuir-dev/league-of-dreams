import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { loadHistory } from "@/lib/history";
import { addDays, fmtDate, must, today } from "@/lib/league";
import { loadCurrentSeason } from "@/lib/live";
import { loadBox, loadClubs, loadSlate, loadStatSeason, type SlateGame, type SlateSide } from "@/lib/mlb";
import { didText } from "@/lib/my-team";
import { playerHref } from "@/lib/player-href";
import { loadOwners } from "@/lib/players";
import { supabase } from "@/lib/supabase";
import { paint, teamLook } from "@/lib/teams";
import c from "./scores.module.css";

export const metadata: Metadata = { title: "MLB scores", description: "Every big-league game today, with the League of Dreams players in each one." };
type Props = { searchParams: Promise<{ day?: string }> };
type Man = { id: number; name: string; team_id: number | null; hitter: boolean; positions: string[] };

export default async function Scores({ searchParams }: Props) {
  const asked = (await searchParams).day ?? "", now = today(), day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : now;
  const [slate, h, cur, season, clubs] = await Promise.all([loadSlate(day).catch(() => null), loadHistory(), loadCurrentSeason(), loadStatSeason(now).catch(() => null), loadClubs(Number(day.slice(0, 4))).catch(() => new Map<number, { abbr: string; name: string }>())]);
  const owners = await loadOwners(cur.year), games = [...(slate?.values() ?? [])];
  const [men, boxes, next] = await Promise.all([
    games.length ? must<Man[]>(supabase.from("players").select("id, name, team_id, hitter, positions").in("id", [...owners.keys()])) : [],
    Promise.all(games.map((g) => (g.state === "Preview" ? null : loadBox(g.pk, g.state === "Final").catch(() => null)))),
    games.length ? [] : must<{ day: string }[]>(supabase.from("mlb_games").select("day").gt("day", day).order("day").limit(1)),
  ]);
  const order = (g: SlateGame) => (g.state === "Live" ? 0 : g.state === "Preview" ? 1 : 2), live = games.some((g) => g.state === "Live");
  const list = games.map((g, i) => ({ g, box: boxes[i] })).sort((a, b) => order(a.g) - order(b.g) || (a.g.start ?? "9").localeCompare(b.g.start ?? "9"));
  const title = !slate ? "MLB's scores aren't loading" : games.length ? (day === now ? "Today in MLB" : fmtDate(day, { weekday: "long", month: "long", day: "numeric" })) : next[0] && next[0].day > addDays(day, 7) ? `First games ${fmtDate(next[0].day, { month: "long", day: "numeric" })}` : "No games";

  /** Our players in a game: everyone who's been in it, or before it starts whoever is due to be. */
  const ours = (g: SlateGame, box: (typeof boxes)[number]) => men.flatMap((p) => {
    const line = box?.get(p.id), did = line ? didText(line, !!line.bat && p.hitter, !!line.pit) : "", s = [g.away, g.home].find((x) => x.id === p.team_id), spot = s?.lineup?.indexOf(p.id) ?? -1;
    const due = s?.pitcher === p.id ? "starting pitcher" : spot >= 0 ? `bats ${["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"][spot]}` : "";
    const f = h.franchiseById.get(owners.get(p.id)!);
    return f && (did || (g.state !== "Final" && due)) ? [{ p, f, text: did || due, hit: !!line?.bat || spot >= 0 }] : [];
  }).sort((a, b) => a.f.name.localeCompare(b.f.name) || Number(b.hit) - Number(a.hit));
  const row = (s: SlateSide, o: SlateSide, g: SlateGame) => (
    <div data-lost={(g.state === "Final" && s.score !== null && o.score !== null && s.score < o.score) || undefined}>
      <span><b className="big">{clubs.get(s.id)?.name ?? ""}</b>{g.state === "Preview" && s.pitcherName && <small>{s.pitcherName} pitching</small>}</span>{s.score !== null && g.state !== "Preview" && <b className="big">{s.score}</b>}
    </div>
  );

  return (
    <div className="wide">
      {live && <AutoRefresh />}
      <div className={c.head}>
        <h1 className="big">{title}</h1>
        {!games.length && season?.over && <p><Link href={`/scores?day=${season.end}`}>See the last day of the {season.year} season</Link></p>}
        {!slate && <p>They&apos;ll be back here on their own, usually within a few minutes.</p>}
      </div>
      <nav className={c.days} aria-label="Day">
        <Link href={`/scores?day=${addDays(day, -1)}`} prefetch={false}>{fmtDate(addDays(day, -1))}</Link>
        {day !== now && <Link href="/scores">Today</Link>}
        <Link href={`/scores?day=${addDays(day, 1)}`} prefetch={false}>{fmtDate(addDays(day, 1))}</Link>
      </nav>
      <ol className={c.games}>
        {list.map(({ g, box }) => {
          const mine = ours(g, box), off = ["Postponed", "Cancelled"].includes(g.detail);
          return (
            <li key={g.pk}>
              <div className={c.game}>
                <p>{off ? g.detail : g.state === "Live" ? <><b className={c.live}>Live</b> {g.inning}</> : g.state === "Final" ? "Final" : g.start ? `${new Date(g.start).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })} CT` : "Time not set"}</p>
                {row(g.away, g.home, g)}{row(g.home, g.away, g)}
              </div>
              <ul className={c.ours}>
                {mine.map(({ p, f, text }) => <li key={p.id} style={paint(teamLook(f.slug))}><i title={f.name}><span className="sr-only">{f.name}: </span></i><span><Link href={playerHref(p.id, p.name)} prefetch={false}>{p.name}</Link> {text} <small>{f.name}</small></span></li>)}
                {!mine.length && !off && <li className={c.none}>None of our players {g.state === "Preview" ? "announced yet" : "in this one"}</li>}
              </ul>
            </li>
          );
        })}
      </ol>
      {games.length > 0 && day < now && <p className={c.small}>Teams shown are who owns each player now.</p>}
    </div>
  );
}
